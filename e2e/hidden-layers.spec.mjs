// Removing a page rebuilds the document. A layer the file has switched off must stay hidden, on screen and in the export, and a
// link to a named place must still lead there.
import { closePages, collectErrors, pageReady, pdfInput, togglePages } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { PDFDocument, PDFName, PDFOperator, PDFString, rgb } from 'pdf-lib'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from './smoke-fixtures.mjs'

test('hidden-layers', async ({ launchBrowser, baseURL }) => {
const n = PDFName.of
const doc = await PDFDocument.create(), [first, , third] = [1, 2, 3].map(() => doc.addPage([400, 400]))
const layer = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Entwurf') }))
first.drawRectangle({ x: 40, y: 300, width: 80, height: 60, color: rgb(0, 0, 1) })
first.pushOperators(PDFOperator.of('BDC', [n('OC'), n('MC0')]))
first.drawRectangle({ x: 200, y: 300, width: 80, height: 60, color: rgb(1, 0, 0) })
first.pushOperators(PDFOperator.of('EMC'))
first.node.Resources().set(n('Properties'), doc.context.obj({ MC0: layer }))
doc.catalog.set(n('OCProperties'), doc.context.obj({ OCGs: [layer], D: { OFF: [layer], Order: [layer] } }))
doc.catalog.set(n('Names'), doc.context.obj({ Dests: { Names: [PDFString.of('ende'), [third.ref, 'Fit']] } }))
first.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 100, 120, 130], Dest: PDFString.of('ende') })))
const input = Buffer.from(await doc.save())

const browser = await launchBrowser(), errors = []
try {
  const p = await browser.newPage({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true })
  collectErrors(p, errors)
  await p.goto(baseURL)
  await pdfInput(p).setInputFiles({ name: 'ebenen.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(p)
  const colours = () => p.locator('.pages .page canvas').first().evaluate(canvas => {
    const at = (x, y) => [...canvas.getContext('2d').getImageData(Math.round(x / 400 * canvas.width), Math.round(y / 400 * canvas.height), 1, 1).data.slice(0, 3)]
    return { plain: at(80, 70), hidden: at(240, 70) }
  })
  const expected = { plain: [0, 0, 255], hidden: [255, 255, 255] }
  assert.deepEqual(await colours(), expected, 'as opened')
  await togglePages(p)
  await p.locator('.page-manager-row').nth(1).click()
  await p.getByRole('button', { name: 'Seite löschen', exact: true }).click()
  await p.getByRole('button', { name: '1 Seite löschen', exact: true }).click()
  await p.waitForFunction(() => document.querySelectorAll('.page-manager-row').length === 2 && !document.querySelector('.pages[data-rebuilding]'))
  await closePages(p)
  await pageReady(p)
  assert.deepEqual(await colours(), expected, 'after removing a page')
  const [download] = await Promise.all([p.waitForEvent('download'), (async () => {
    await p.getByRole('button', { name: 'Exportieren', exact: true }).click()
    await confirmDefaultExport(p)
  })()])
  const output = await PDFDocument.load(readFileSync(await download.path()))
  assert.equal(output.getPageCount(), 2)
  assert.equal(output.catalog.lookup(n('OCProperties')).lookup(n('D')).lookup(n('OFF')).size(), 1, 'the layer is off in the export')
  const link = output.getPage(0).node.Annots().lookup(0)
  assert.equal(link.lookup(n('Dest')).get(0), output.getPage(1).ref, 'the link leads to the page')
  assert.deepEqual(errors, [])
  console.log('PASS hidden-layers: Nach dem Löschen einer Seite bleibt eine ausgeblendete Ebene ausgeblendet, am Bildschirm und im Export; der Link auf ein benanntes Ziel führt weiter dorthin.')
} finally { await browser.close() }
})
