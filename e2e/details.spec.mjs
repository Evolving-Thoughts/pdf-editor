// T39.3: own details are kept only in the vault, offered in a real form field and in a text box, and put in only with a click.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, pageReady, pdfInput, VAULT_PASSWORD } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('details', async ({ launchBrowser, baseURL }) => {
const baseUrl = baseURL ?? 'http://127.0.0.1:5173'
const out = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/details-smoke'
mkdirSync(out, { recursive: true })

const doc = await PDFDocument.create()
const sheet = doc.addPage([595, 842])
sheet.drawText('Antrag', { x: 50, y: 780, size: 18, font: await doc.embedFont(StandardFonts.Helvetica) })
const form = doc.getForm()
form.createTextField('Vorname').addToPage(sheet, { x: 50, y: 700, width: 220, height: 24 })
form.createTextField('Bemerkung').addToPage(sheet, { x: 50, y: 640, width: 220, height: 24 })
const bytes = Buffer.from(await doc.save())
/** A form without fields: „Vorname:“ before a line becomes a suggested field (T39.4). */
const emptyForm = await (async () => {
  const empty = await PDFDocument.create(), page = empty.addPage([595, 842]), font = await empty.embedFont(StandardFonts.Helvetica)
  page.drawText('Anmeldung', { x: 60, y: 770, size: 18, font })
  page.drawText('Vorname:', { x: 60, y: 700, size: 11, font })
  page.drawLine({ start: { x: 120, y: 698 }, end: { x: 400, y: 698 }, thickness: 0.8 })
  return Buffer.from(await empty.save())
})()

/** Every string in every IndexedDB database and in localStorage that contains one of the words. */
const plaintext = (page, words) => page.evaluate(async words => {
  const found = []
  const look = (where, value) => { const text = typeof value === 'string' ? value : JSON.stringify(value); for (const word of words) if (text?.includes(word)) found.push(`${where}: ${word}`) }
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
    for (const store of db.objectStoreNames) {
      const all = await new Promise(resolve => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => resolve(r.result) })
      look(`${name}/${store}`, all)
    }
    db.close()
  }
  for (let i = 0; i < localStorage.length; i++) look(`localStorage/${localStorage.key(i)}`, localStorage.getItem(localStorage.key(i)))
  return found
}, words)

/** Two frames: whatever the last click lets React show is on screen. */
const settled = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))

const errors = []
const browser = await launchBrowser()
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(baseUrl)

  // Enter own details: only with an open vault, from the start page.
  await page.getByRole('button', { name: 'Eigene Angaben …', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Eigene Angaben' })
  await dialog.waitFor()
  await dialog.getByRole('textbox', { name: 'Vorname', exact: true }).fill('Erika')
  await dialog.getByRole('textbox', { name: 'Nachname', exact: true }).fill('Mustermann')
  await dialog.getByRole('button', { name: 'Angabe hinzufügen', exact: true }).click()
  await dialog.getByRole('combobox', { name: 'Art' }).last().selectOption('email')
  await dialog.getByRole('textbox', { name: 'E-Mail', exact: true }).fill('erika@example.org')
  await page.screenshot({ path: join(out, 'details-dialog.png') })
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(await plaintext(page, ['Mustermann', 'erika@example.org']), [], 'kept only sealed')

  // A real form field: the fitting detail is offered, nothing is put in without a click.
  await pdfInput(page).setInputFiles({ name: 'antrag.pdf', mimeType: 'application/pdf', buffer: bytes })
  await pageReady(page)
  const firstName = page.getByRole('textbox', { name: 'Vorname', exact: true })
  await firstName.click()
  const offer = page.getByRole('group', { name: 'Eigene Angaben einsetzen' })
  await offer.waitFor()
  assert.deepEqual(await offer.getByRole('button').allTextContents(), ['ErikaVorname'], 'only the fitting detail')
  assert.equal(await firstName.inputValue(), '', 'nothing without a click')
  assert.ok(await offer.getByRole('button').first().evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }), 'the offer is seen, not cut off or covered')
  await page.screenshot({ path: join(out, 'field-offer.png') })
  await offer.getByRole('button', { name: 'Erika einsetzen (Vorname)' }).click()
  assert.equal(await firstName.inputValue(), 'Erika')
  await offer.waitFor({ state: 'detached' })
  // A field nothing fits offers nothing.
  await page.getByRole('textbox', { name: 'Bemerkung', exact: true }).click()
  await settled(page)
  assert.equal(await offer.count(), 0, 'no offer where nothing fits')

  // A text box: every detail is offered while it is empty.
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').first().click({ position: { x: 300, y: 400 } })
  await offer.waitFor()
  assert.equal(await offer.getByRole('button').count(), 3)
  await offer.getByRole('button', { name: 'Mustermann einsetzen (Nachname)' }).click()
  assert.equal(await page.locator('.textbox textarea').last().inputValue(), 'Mustermann')
  await page.keyboard.press('Escape')
  await page.screenshot({ path: join(out, 'textbox.png') })

  // A suggested field (T39.4) offers the fitting detail before it is a field; putting it in makes the field with the value, one undo step.
  await pdfInput(page).setInputFiles({ name: 'leer.pdf', mimeType: 'application/pdf', buffer: emptyForm })
  await pageReady(page)
  const suggested = page.getByRole('textbox', { name: 'Vorgeschlagenes Feld: Vorname', exact: true })
  await suggested.click()
  await offer.waitFor()
  assert.deepEqual(await offer.getByRole('button').allTextContents(), ['ErikaVorname'], 'a suggested field offers the fitting detail')
  await page.screenshot({ path: join(out, 'suggestion-offer.png') })
  await offer.getByRole('button', { name: 'Erika einsetzen (Vorname)' }).click()
  const made = page.locator('.pages').getByRole('textbox', { name: 'Vorname', exact: true })
  await made.waitFor()
  assert.equal(await made.inputValue(), 'Erika')
  assert.equal(await suggested.count(), 0, 'the suggestion became the field')
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
  await made.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.pages .field-overlay').count(), 0, 'field and value went in one undo step')

  // Locked after a reload (the smoke helper unlocks; lock it again): nothing is offered.
  await page.reload()
  await page.getByRole('button', { name: 'Tresor sperren', exact: true }).click()
  await pdfInput(page).setInputFiles({ name: 'antrag.pdf', mimeType: 'application/pdf', buffer: bytes })
  await pageReady(page)
  await page.getByRole('textbox', { name: 'Vorname', exact: true }).click()
  await settled(page)
  assert.equal(await offer.count(), 0, 'a locked vault offers nothing')

  // Delete the details: unlocked through the menu, the list emptied and saved.
  await page.locator('header.toolbar .bar-file').click()
  await page.getByRole('menuitem', { name: 'Eigene Angaben …' }).click()
  const unlock = page.getByRole('dialog', { name: 'Tresor entsperren' })
  await unlock.getByLabel('Passwort für den Tresor').fill(VAULT_PASSWORD)
  await unlock.getByRole('button', { name: 'Entsperren', exact: true }).click()
  await dialog.waitFor()
  for (const name of ['Vorname entfernen', 'Nachname entfernen', 'E-Mail entfernen']) await dialog.getByRole('button', { name }).click()
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.getByRole('textbox', { name: 'Vorname', exact: true }).click()
  await settled(page)
  assert.equal(await offer.count(), 0, 'deleted details are not offered')
  assert.deepEqual(errors, [])
  await context.close()
  console.log('details smoke: ok')
} finally {
  await browser.close()
}
})
