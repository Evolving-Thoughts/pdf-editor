import { AUTO_SAVE_STATUS, chooseTool, collectErrors, draftEntry, launchBrowser, openDrafts, SAVE_DRAFT, SAVING_DRAFT, saveDraft, savedStatus } from './browser-helper.mjs'
// Real UI + IndexedDB regression: explicit save is durable, includes active text,
// stays truthful during concurrent edits, handles failure/retry and document switches.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
const base = process.env.SMOKE_URL ?? 'http://localhost:5203'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-editor-save-'))
mkdirSync(artifacts, { recursive: true })
const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, acceptDownloads: true })
const errors = [],
  downloads = []
collectErrors(page, errors)
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
page.on('download', (d) => downloads.push(d.suggestedFilename()))
async function records() {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('pdf-editor-drafts')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    const all = await new Promise((resolve, reject) => {
      const r = db.transaction('drafts', 'readonly').objectStore('drafts').getAll()
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    db.close()
    return all
  })
}
try {
  await page.goto(base)
  const fileButton = page.locator('header.toolbar .bar-file')
  const saveItem = name => page.getByRole('menu', { name: 'Datei' }).getByRole('menuitem', { name, exact: true })
  const saveEnabled = async name => {
    await fileButton.click()
    const enabled = await saveItem(name).isEnabled()
    await page.keyboard.press('Escape')
    return enabled
  }
  assert.equal(await fileButton.count(), 0, 'no save action without an active document')
  const doc = await PDFDocument.create()
  doc.addPage([600, 800])
  const bytes = Buffer.from(await doc.save())
  await page
    .locator('input[accept="application/pdf"]')
    .setInputFiles({ name: 'save-one.pdf', mimeType: 'application/pdf', buffer: bytes })
  await page.waitForFunction(() => document.querySelector('.page canvas')?.width > 0)
  for (let tries = 0; tries < 100 && (await records()).length === 0; tries++) await page.waitForTimeout(50) // The initial empty-draft write.
  assert.match(await page.locator('.draft-save-status').textContent(), AUTO_SAVE_STATUS)
  // Instrument actual writes; a keepalive request can hold transaction completion.
  await page.evaluate(() => {
    window.saveTrace = []
    window.failWrites = false
    window.holdWrites = false
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'drafts') {
        if (window.failWrites) throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
        window.saveTrace.push({ at: performance.now(), record: structuredClone(args[0]) })
      }
      return put.apply(this, args)
    }
    const transaction = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = transaction.apply(this, args)
      if (args[1] === 'readwrite' && tx.objectStoreNames.contains('drafts') && window.holdWrites) {
        const keepAlive = () => {
          const r = tx.objectStore('drafts').get('__test_keepalive__')
          r.onsuccess = () => {
            if (window.holdWrites) keepAlive()
          }
        }
        keepAlive()
      }
      return tx
    }
  })
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').click({ position: { x: 200, y: 400 } })
  const text = page.locator('.textbox textarea')
  await text.click() // Enter editing through a real focus/click before replacing text.
  await text.fill('Noch aktiv bearbeiteter Text') // Deliberately no Escape/blur.
  // The debounced write from adding the box must be stored before counting.
  await page.waitForFunction(() => window.saveTrace.some(({ record }) => record.overlays.length === 1))
  await page.evaluate(() => { window.saveTrace = [] })
  // Whether the menu is quicker than the 500 ms autosave or not: one state, one write.
  await saveDraft(page)
  await savedStatus(page).waitFor()
  let trace = await page.evaluate(() => window.saveTrace)
  assert.equal(trace.length, 1, 'manual save takes over the debounced write instead of duplicating it')
  assert.equal(trace[0].record.overlays[0].text, 'Noch aktiv bearbeiteter Text')
  // The slow way round on purpose: the autosave has written first, the manual save adds no second write.
  await text.click()
  await text.fill('Erst automatisch gespeichert')
  await page.evaluate(() => { window.saveTrace = [] })
  await text.evaluate((field) => field.blur())
  await page.waitForFunction(() => window.saveTrace.length === 1)
  await saveDraft(page)
  await savedStatus(page).waitFor()
  trace = await page.evaluate(() => window.saveTrace)
  assert.equal(trace.length, 1, 'manual save after the autosave of the same state writes nothing new')
  assert.equal(trace[0].record.overlays[0].text, 'Erst automatisch gespeichert')
  await text.click()
  await text.fill('Noch aktiv bearbeiteter Text')
  await saveDraft(page)
  await savedStatus(page).waitFor()
  const first = (await records())[0],
    firstId = first.id
  assert.equal(first.overlays[0].text, 'Noch aktiv bearbeiteter Text')
  // Strg+S saves from inside the text field instead of opening the browser dialog.
  await text.click() // Enter editing through a real focus/click before replacing text.
  await text.fill('Mit Strg+S gespeichert')
  await text.press('Control+s')
  // The status still reads „gespeichert“ from the first save, so wait for the record itself.
  for (let tries = 0; tries < 30 && (await records())[0].overlays[0].text !== 'Mit Strg+S gespeichert'; tries++) await page.waitForTimeout(100)
  assert.equal((await records())[0].overlays[0].text, 'Mit Strg+S gespeichert')
  // Do not announce saved until the transaction is complete; later uncommitted
  // textarea input also invalidates confirmation of the earlier snapshot.
  // A state already stored is not written again, so there has to be something new to hold.
  await text.click()
  await text.fill('Wird gehalten')
  await page.evaluate(() => {
    window.holdWrites = true
  })
  await saveDraft(page)
  await page.getByText('Entwurf wird gespeichert …', { exact: true }).waitFor()
  assert.equal(await saveEnabled(SAVING_DRAFT), false)
  await text.click() // Enter editing through a real focus/click before replacing text.
  await text.fill('Neue Eingabe während der Speicherung')
  await page.waitForTimeout(100)
  assert.equal(
    await savedStatus(page).count(),
    0,
  )
  await page.evaluate(() => {
    window.holdWrites = false
  })
  await page.waitForFunction(() => !document.querySelector('.draft-save-status')?.textContent.includes('wird gespeichert'))
  assert.match(await page.locator('.draft-save-status').textContent(), AUTO_SAVE_STATUS)
  await saveDraft(page)
  await savedStatus(page).waitFor()
  assert.equal((await records())[0].overlays[0].text, 'Neue Eingabe während der Speicherung')
  // A failed automatic save is said once in the footer instead of the old time; the next save recovers.
  const alert = page.locator('.draft-save-status [role="alert"]')
  await page.evaluate(() => { window.failWrites = true })
  await text.fill('Automatisch nicht gespeichert'); await text.evaluate((field) => field.blur())
  await alert.filter({ hasText: /^Nicht gespeichert – / }).waitFor()
  assert.doesNotMatch(await page.locator('.draft-save-status').textContent(), /Automatisch gespeichert/)
  await page.evaluate(() => {
    window.alertChanges = 0
    new MutationObserver(() => { window.alertChanges++ }).observe(document.querySelector('.draft-save-status [role="alert"]'), { childList: true, subtree: true, characterData: true })
  })
  await text.fill('Wieder nicht gespeichert'); await text.evaluate((field) => field.blur())
  await page.waitForTimeout(900)
  assert.equal(await page.evaluate(() => window.alertChanges), 0, 'a repeated failure is not announced again')
  await page.evaluate(() => { window.failWrites = false })
  await text.fill('Neue Eingabe während der Speicherung'); await text.evaluate((field) => field.blur())
  await page.locator('.draft-save-status').filter({ hasText: /^Wieder gespeichert · [^·]+ · nur auf diesem Gerät$/ }).waitFor()
  assert.equal(await alert.textContent(), '')
  // Quota/private-storage failures must never produce a success confirmation.
  await page.evaluate(() => {
    window.failWrites = true
  })
  await text.click() // Enter editing through a real focus/click before replacing text.
  await text.fill('Nach einem Fehler erneut speichern')
  await saveDraft(page)
  await page.locator('.draft-save-status [role="alert"]:not(:empty)').waitFor()
  assert.match(await page.locator('.draft-save-status').textContent(), /nicht gespeichert/)
  assert.equal(await saveEnabled(SAVE_DRAFT), true)
  assert.equal((await records())[0].overlays[0].text, 'Neue Eingabe während der Speicherung')
  await page.evaluate(() => {
    window.failWrites = false
  })
  await saveDraft(page)
  await savedStatus(page).waitFor()
  assert.equal((await records())[0].overlays[0].text, 'Nach einem Fehler erneut speichern')
  await page.screenshot({ path: join(artifacts, 'desktop-saved.png') })
  // A new document does not inherit a success/error message for the old one.
  await page
    .locator('input[accept="application/pdf"]')
    .setInputFiles({ name: 'save-two.pdf', mimeType: 'application/pdf', buffer: bytes })
  await page.getByText('save-two.pdf · 1 Seite', { exact: true }).waitFor()
  assert.match(await page.locator('.draft-save-status').textContent(), AUTO_SAVE_STATUS)
  await saveDraft(page)
  await savedStatus(page).waitFor()
  assert.equal((await records()).length, 2, 'saving does not duplicate an existing draft')
  await page.reload()
  await openDrafts(page)
  await draftEntry(page, /^save-one\.pdf/).click()
  await page.waitForSelector('.textbox')
  assert.equal(await text.inputValue(), 'Nach einem Fehler erneut speichern')
  assert.equal(
    (await records()).find((r) => r.id === firstId).overlays[0].text,
    'Nach einem Fehler erneut speichern',
  )
  await page.setViewportSize({ width: 390, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await saveDraft(page)
  await savedStatus(page).waitFor()
  const box = await fileButton.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 390)
  await page.screenshot({ path: join(artifacts, 'mobile-saved.png') })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(artifacts, 'mobile-dark-saved.png') })
  assert.deepEqual(downloads, [], 'local save does not export/download a PDF')
  assert.deepEqual(errors, [])
  console.log(
    'PASS manual local save: active text, immediate durable write, keyboard, pending edits, failure/retry, document identity, reload, narrow light/dark',
  )
} finally {
  await browser.close()
}
