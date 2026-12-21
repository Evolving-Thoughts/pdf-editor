// „Zuletzt bearbeitet“ on the start page: each entry shows a small picture of its first page, stored only sealed in the vault;
// drafts sharing a file name keep the number they got when they were made, also after the oldest is deleted.
import assert from 'node:assert/strict'
import { PDFDocument, rgb } from 'pdf-lib'
import { collectErrors, confirmDeleteDraft, openDrafts, pageReady, pdfInput, vaultReady, withPasswordVault } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('recent-previews', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const FILE = 'Vertrag.pdf'
const doc = await PDFDocument.create()
// A dark block on the first page: the picture is not blank paper.
doc.addPage([595, 842]).drawRectangle({ x: 0, y: 421, width: 595, height: 421, color: rgb(0.1, 0.2, 0.3) })
const pdf = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await withPasswordVault(context)
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)
  await vaultReady(page)

  // Three drafts of the same file name, one after the other.
  for (let made = 0; made < 3; made += 1) {
    await pdfInput(page).setInputFiles({ name: FILE, mimeType: 'application/pdf', buffer: pdf })
    await pageReady(page)
    await page.locator('.draft-save-status').getByText(/Automatisch/).waitFor()
    // The menu saves the shown draft first and lists it: it is stored.
    await page.locator('header.toolbar .bar-file').click()
    await page.getByRole('menu', { name: 'Datei' }).getByRole('menuitem', { name: 'Zuletzt bearbeitet …', exact: true }).click()
    await page.waitForFunction(count => document.querySelectorAll('.drafts-menu .draft-open').length === count, made + 1)
    await page.keyboard.press('Escape')
  }
  const rows = page.locator('.start .recent-row')
  const names = () => rows.locator('.recent-name').allTextContents()
  const pictures = () => rows.locator('.recent-sheet img.recent-preview').count()
  // The pictures are made after the save, beside it: wait until the vault holds all three (only their keys are readable).
  await page.waitForFunction(async () => {
    const db = await new Promise(resolve => { const request = indexedDB.open('pdf-editor-vault'); request.onsuccess = () => resolve(request.result) })
    const transaction = db.transaction('image-assets', 'readonly'), keys = transaction.objectStore('image-assets').getAllKeys()
    await new Promise(resolve => { transaction.oncomplete = resolve })
    db.close()
    return keys.result.filter(key => key[1] === '#preview').length === 3
  }, undefined, { polling: 200 })
  await page.reload()
  await vaultReady(page)
  await openDrafts(page)
  await rows.nth(2).waitFor()
  assert.deepEqual((await names()).sort(), [FILE, `${FILE} (2)`, `${FILE} (3)`])
  await page.waitForFunction(() => document.querySelectorAll('.start .recent-sheet img.recent-preview').length === 3)
  const picture = await rows.first().locator('img.recent-preview').evaluate(image => ({
    src: image.getAttribute('src'), alt: image.getAttribute('alt'), width: image.naturalWidth, shown: image.getBoundingClientRect().width,
  }))
  assert.match(picture.src, /^data:image\/jpeg;base64,/)
  assert.equal(picture.alt, '', 'decorative: the name next to it says what it is')
  assert.ok(picture.width > 0 && picture.width <= 200, `a small picture: ${picture.width} px`)
  assert.ok(picture.src.length < 12_000, `a few KB: ${picture.src.length} characters`)
  assert.ok(picture.shown > 30 && picture.shown <= 48, `fits the sheet: ${picture.shown} px`)

  // Nothing of the picture lies readable in the browser.
  const readable = await page.evaluate(async () => {
    const found = []
    const look = value => {
      if (typeof value === 'string') { if (value.startsWith('data:image') || value.includes('/9j/')) found.push(value.slice(0, 30)) }
      else if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) { if (new TextDecoder('latin1').decode(value).includes('data:image')) found.push('bytes') }
      else if (value && typeof value === 'object') Object.values(value).forEach(look)
    }
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise(resolve => { const request = indexedDB.open(name); request.onsuccess = () => resolve(request.result) })
      for (const store of db.objectStoreNames) {
        const transaction = db.transaction(store, 'readonly'), values = transaction.objectStore(store).getAll()
        await new Promise(resolve => { transaction.oncomplete = resolve })
        look(values.result)
      }
      db.close()
    }
    for (let index = 0; index < localStorage.length; index += 1) look(localStorage.getItem(localStorage.key(index)))
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) if (request.url.startsWith('data:')) found.push(request.url.slice(0, 30))
    }
    return found
  })
  assert.deepEqual(readable, [], 'the picture lies only sealed')
  await page.screenshot({ path: `${process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts'}/start-previews.png` })

  // Deleting the oldest (the plain name) leaves the others their number.
  await page.getByRole('button', { name: `„${FILE}“ aus „Zuletzt bearbeitet“ entfernen`, exact: true }).click()
  await confirmDeleteDraft(page)
  await page.waitForFunction(() => document.querySelectorAll('.start .recent-row').length === 2)
  assert.deepEqual((await names()).sort(), [`${FILE} (2)`, `${FILE} (3)`])
  assert.equal(await pictures(), 2)
  await page.reload()
  await vaultReady(page)
  await openDrafts(page)
  await rows.nth(1).waitFor()
  assert.deepEqual((await names()).sort(), [`${FILE} (2)`, `${FILE} (3)`], 'the numbers stay after a reload')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
})
