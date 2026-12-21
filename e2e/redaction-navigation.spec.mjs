// Claude review 3 (note): a redacted export leaves out bookmarks and link targets on purpose; the export result says so in one
// sentence when the document had them.
import { chooseTool, clickExport, collectErrors, confirmRedaction, DOWNLOAD, exportDialog, exportDone, pageReady, pdfInput } from './browser-helper.mjs'
import { confirmExportRisks, finishExport } from './export-smoke-helper.mjs'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('redaction-navigation', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page1 = doc.addPage([595, 842])
page1.drawText('Kontonummer 12345678 bleibt geheim.', { x: 60, y: 700, font, size: 14 })
page1.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 400, 200, 420], A: { S: 'URI', URI: PDFString.of('https://example.org') } })]))
const root = doc.context.nextRef(), item = doc.context.register(doc.context.obj({ Title: PDFString.of('Kapitel'), Parent: root, Dest: [page1.ref, 'Fit'] }))
doc.context.assign(root, doc.context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }))
doc.catalog.set(PDFName.of('Outlines'), root)
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
  collectErrors(p, errors)
  await p.goto(base)
  await pdfInput(p).setInputFiles({ name: 'navigation.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(p)
  await chooseTool(p, 'Schwärzen')
  const page = p.locator('.pages .page').first(), box = await page.boundingBox(), k = box.width / 595
  await p.mouse.move(box.x + 55 * k, box.y + (842 - 718) * k); await p.mouse.down()
  await p.mouse.move(box.x + 300 * k, box.y + (842 - 695) * k, { steps: 4 }); await p.mouse.up()
  await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
  await p.getByRole('dialog', { name: 'Endgültig schwärzen?' }).locator('.redaction-plan').waitFor({ timeout: 60_000 })
  await confirmRedaction(p)
  await p.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'), null, { timeout: 60_000 })
  await p.keyboard.press('Escape')
  await clickExport(p)
  const download = p.waitForEvent('download')
  await confirmExportRisks(p)
  await exportDialog(p).getByRole('button', { name: DOWNLOAD }).click()
  await download
  const done = exportDone(p)
  await done.waitFor()
  const said = (await done.innerText()).replace(/\s+/g, ' ')
  assert.match(said, /Lesezeichen und Links des Originals sind nicht in der Datei/, said)
  await finishExport(p)
  assert.deepEqual(errors, [])
  console.log('PASS redaction-navigation: after a redacted export the result says that the original\'s bookmarks and links are not in the file.')
} finally { await browser.close() }
})
