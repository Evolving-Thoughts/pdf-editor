// Gemini review 3: field suggestions shown for an unsigned document go away as soon as a signed PDF is inserted (the output is
// signed then). Nothing of them can be accepted, „Alle übernehmen“ included: no new field goes into a signed document.
import { closePages, collectErrors, pdfInput, togglePages } from './browser-helper.mjs'
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('field-suggestions-signed', async ({ launchBrowser, baseURL }) => {
async function emptyForm() {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842]), font = await doc.embedFont(StandardFonts.Helvetica)
  const text = (value, x, y, size = 11) => page.drawText(value, { x, y, size, font })
  const line = (x0, x1, y) => page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness: 0.8, color: rgb(0, 0, 0) })
  text('Anmeldung zum Kurs', 60, 770, 18)
  text('Name:', 60, 700); line(110, 400, 698)
  text('Geburtsdatum:', 60, 660); line(140, 400, 658)
  return doc.save()
}

/** A PDF with a filled signature field: the signature check answers „signed“. */
async function signedPdf() {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842]), font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Unterschriebener Vertrag', { x: 60, y: 760, size: 16, font })
  const signature = doc.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', Contents: PDFString.of('0') })
  const field = doc.context.register(doc.context.obj({ FT: 'Sig', T: PDFString.of('Unterschrift'), V: doc.context.register(signature), Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 0, 0], P: page.ref }))
  page.node.set(PDFName.of('Annots'), doc.context.obj([field]))
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [field], SigFlags: 3 }))
  return doc.save()
}

const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1280, height: 1100 } }), errors = []
collectErrors(p, errors)
const settled = () => p.waitForFunction(() => !document.querySelector('.page-manager-message')?.textContent.includes('aktualisiert') && document.querySelector('.page-manager-preview canvas')?.width > 0)
try {
  await p.goto(baseURL ?? 'http://127.0.0.1:5199')
  await pdfInput(p).setInputFiles({ name: 'anmeldung.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await emptyForm()) })
  await p.waitForFunction(() => document.querySelectorAll('.field-suggestion').length >= 2)

  await togglePages(p); await settled()
  await p.getByRole('button', { name: 'Seiten einfügen', exact: true }).click()
  await p.getByLabel('Quelle', { exact: true }).selectOption('file')
  await p.locator('.page-insert-dialog input[type=file]').setInputFiles({ name: 'vertrag.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await signedPdf()) })
  await p.getByLabel('Einfügeposition').selectOption('1')
  await p.locator('.page-insert-dialog').getByRole('button', { name: 'Einfügen', exact: true }).click(); await settled()
  await closePages(p)
  await p.waitForFunction(() => document.querySelectorAll('.pages .page').length === 2)
  await p.getByText('Dieses PDF ist digital signiert', { exact: false }).first().waitFor({ timeout: 15_000 })
  await p.waitForTimeout(500)
  assert.equal(await p.locator('.field-suggestion').count(), 0, 'no suggestion stays on a page of a signed output')
  assert.equal(await p.getByRole('button', { name: 'Alle übernehmen', exact: true }).count(), 0, 'nothing to take over')
  assert.deepEqual(errors, [])
  console.log('PASS field-suggestions-signed: nach dem Einfügen einer signierten PDF verschwinden die Feldvorschläge, nichts lässt sich übernehmen.')
} finally {
  await browser.close()
}
})
