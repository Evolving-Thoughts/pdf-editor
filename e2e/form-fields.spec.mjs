// qa: dev-server (test hooks, /src modules or page.route)
import { chooseTool, collectErrors, pdfInput } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
// T39.4: an empty form without fields gets suggestions; writing into one or ticking it makes a field, the tool „Formularfeld“
// draws, renames and deletes fields, and the export carries real AcroForm fields that pdf.js reads.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('form-fields', async ({ launchBrowser, baseURL }) => {
const out = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-form-fields-'))
mkdirSync(out, { recursive: true })
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1280, height: 1100 }, acceptDownloads: true }), errors = []
collectErrors(p, errors)
const btn = name => p.getByRole('button', { name, exact: true })
const pages = p.locator('.pages')
const suggestions = () => p.locator('.field-suggestion')

async function emptyForm() {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842]), font = await doc.embedFont(StandardFonts.Helvetica)
  const text = (value, x, y, size = 11) => page.drawText(value, { x, y, size, font })
  const line = (x0, x1, y) => page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness: 0.8, color: rgb(0, 0, 0) })
  const box = (x, y) => page.drawRectangle({ x, y, width: 11, height: 11, borderWidth: 0.8, borderColor: rgb(0, 0, 0) })
  text('Anmeldung zum Kurs', 60, 770, 18)
  text('Name:', 60, 700); line(110, 400, 698)
  text('Geburtsdatum:', 60, 660); line(140, 400, 658)
  text('Mitglied:', 60, 620); box(120, 619); text('ja', 136, 620); box(170, 619); text('nein', 186, 620)
  text('Bitte vollständig ausfüllen und unterschreiben.', 60, 560)
  return doc.save()
}

async function widgets(bytes) {
  return p.evaluate(async data => {
    const { getDocument, GlobalWorkerOptions } = await import('/node_modules/pdfjs-dist/build/pdf.mjs'); GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
    const task = getDocument({ data: new Uint8Array(data) }), doc = await task.promise
    const found = (await (await doc.getPage(1)).getAnnotations()).filter(a => a.subtype === 'Widget').map(a => ({ name: a.fieldName, value: a.fieldValue, type: a.fieldType }))
    await task.destroy(); return found
  }, Array.from(bytes))
}

try {
  await p.goto(baseURL ?? 'http://127.0.0.1:5193')
  await pdfInput(p).setInputFiles({ name: 'anmeldung.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await emptyForm()) })
  // Name, Geburtsdatum and the two boxes; the sentence and the title are no fields.
  await p.waitForFunction(() => document.querySelectorAll('.field-suggestion').length >= 4)
  assert.equal(await suggestions().count(), 4)
  await p.locator('.field-banner').getByText('Seite 1: 4 Felder vorgeschlagen – bitte prüfen, ob sie passen.').waitFor()
  await p.screenshot({ path: join(out, 'suggestions.png') })

  // Writing into a suggestion makes it a field and the typing goes on in it.
  await pages.getByRole('textbox', { name: 'Vorgeschlagenes Feld: Name', exact: true }).click()
  await p.keyboard.type('Ada Lovelace')
  const name = pages.getByRole('textbox', { name: 'Name', exact: true })
  await name.waitFor()
  assert.equal(await name.inputValue(), 'Ada Lovelace')
  assert.equal(await suggestions().count(), 3)
  // Ticking a box makes it a checkbox field, ticked.
  await pages.getByRole('checkbox', { name: 'Vorgeschlagenes Feld: ja', exact: true }).click()
  assert.equal(await pages.getByRole('checkbox', { name: 'ja', exact: true }).isChecked(), true)
  // One suggestion put aside, the rest of the page taken as one step.
  await pages.locator('.field-suggestion', { has: p.getByRole('checkbox', { name: 'Vorgeschlagenes Feld: nein' }) }).hover()
  await btn('Vorschlag „nein“ verwerfen').click()
  assert.equal(await suggestions().count(), 1)
  await btn('Alle übernehmen').click()
  assert.equal(await suggestions().count(), 0)
  assert.equal(await p.locator('.field-overlay').count(), 3)
  await btn('Rückgängig').click()
  assert.equal(await p.locator('.field-overlay').count(), 2)
  await btn('Wiederholen').click()
  assert.equal(await p.locator('.field-overlay').count(), 3)

  // The tool draws a field, its bar renames it; Entf deletes one.
  await chooseTool(p, 'Formularfeld')
  await p.locator('.field-banner').getByRole('button', { name: 'Text', exact: true }).waitFor()
  const sheet = await p.locator('.pages .page').first().boundingBox()
  await p.mouse.move(sheet.x + 110, sheet.y + 230); await p.mouse.down()
  await p.mouse.move(sheet.x + 250, sheet.y + 244, { steps: 6 }); await p.mouse.move(sheet.x + 300, sheet.y + 250, { steps: 4 }); await p.mouse.up()
  assert.equal(await p.locator('.field-overlay').count(), 4)
  const rename = p.locator('.field-options').getByRole('textbox', { name: 'Name', exact: true })
  await rename.fill('Ort'); await rename.press('Enter')
  await p.getByRole('group', { name: 'Formularfeld: Ort', exact: true }).waitFor()
  await p.screenshot({ path: join(out, 'field-tool.png') })
  await p.getByRole('group', { name: 'Formularfeld: Geburtsdatum', exact: true }).click()
  await p.keyboard.press('Delete')
  assert.equal(await p.locator('.field-overlay').count(), 3)

  await chooseTool(p, 'Ausfüllen')
  await pages.getByRole('textbox', { name: 'Ort', exact: true }).fill('Berlin')
  const download = p.waitForEvent('download'); await btn('Exportieren').click(); await confirmDefaultExport(p)
  const file = join(out, 'anmeldung-bearbeitet.pdf'); await (await download).saveAs(file)
  const bytes = readFileSync(file)
  const form = (await PDFDocument.load(bytes)).getForm()
  assert.equal(form.getTextField('Name').getText(), 'Ada Lovelace')
  assert.equal(form.getTextField('Ort').getText(), 'Berlin')
  assert.equal(form.getCheckBox('ja').isChecked(), true)
  const read = await widgets(bytes)
  assert.deepEqual(read.map(widget => widget.name).sort(), ['Name', 'Ort', 'ja'])
  assert.equal(read.find(widget => widget.name === 'Name').value, 'Ada Lovelace')

  // Phone 320 × 640: the sentence over the buttons in the whole width, both buttons in one row, the page keeps well over half
  // the height above the banner (as phone-chrome for Schwärzen); the hint about writing waits for wide screens.
  const phone = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true })
  collectErrors(phone, errors)
  await phone.goto(baseURL ?? 'http://127.0.0.1:5193')
  await pdfInput(phone).setInputFiles({ name: 'anmeldung.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await emptyForm()) })
  const banner = phone.locator('.field-banner'); await banner.waitFor(); await phone.waitForTimeout(300)
  const layout = await banner.evaluate(el => {
    const box = r => { const { left, top, right, bottom } = r.getBoundingClientRect(); return { left, top, right, bottom } }
    const pages = document.querySelector('.pages').getBoundingClientRect()
    return { banner: box(el), text: box(el.querySelector(':scope > span')), buttons: [...el.querySelectorAll(':scope > button')].map(box),
      share: (el.getBoundingClientRect().top - Math.max(pages.top, 0)) / innerHeight, hint: el.querySelector('small')?.checkVisibility() }
  })
  assert.ok(layout.text.right - layout.text.left >= layout.banner.right - layout.banner.left - 30, `phone: the sentence takes the banner's width (${JSON.stringify(layout)})`)
  assert.ok(layout.buttons.length === 2 && Math.abs(layout.buttons[0].top - layout.buttons[1].top) < 1 && layout.buttons[0].top >= layout.text.bottom, `phone: both buttons in one row under the sentence (${JSON.stringify(layout)})`)
  assert.ok(layout.share >= 0.56, `phone: the page keeps well over half the height above the banner (${layout.share.toFixed(3)})`)
  assert.equal(layout.hint, false, 'phone: the hint about writing waits for wide screens')
  await phone.screenshot({ path: join(out, 'suggestions-320.png') })
  await phone.close()

  assert.deepEqual(errors, [])
  console.log('form-fields-smoke: ok')
} finally {
  await browser.close()
}
})
