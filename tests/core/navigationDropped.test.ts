// Claude review 3 (note): a redacted export leaves out bookmarks and link targets; the export result says so when there were any.
import { expect, test } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { preflightExport } from '../../src/core/pdf/preflight'
import { inspectPages } from '../../src/core/pdf/pageOperations'

async function document({ outline, link }: { outline: boolean; link: boolean }) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([300, 300])
  page.drawText('Text', { x: 20, y: 200, font, size: 12 })
  if (link) page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 50, 30], A: { S: 'URI', URI: PDFString.of('https://example.org') } })]))
  if (outline) {
    const root = doc.context.nextRef(), item = doc.context.register(doc.context.obj({ Title: PDFString.of('Kapitel'), Parent: root, Dest: [page.ref, 'Fit'] }))
    doc.context.assign(root, doc.context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }))
    doc.catalog.set(PDFName.of('Outlines'), root)
  }
  const bytes = await doc.save()
  return { original: bytes, pages: await inspectPages(bytes, 'nav') }
}

test('a redacted export of a document with bookmarks and links names both as left out', async () => {
  const { original, pages } = await document({ outline: true, link: true })
  const report = await preflightExport({ original, state: { pages, overlays: [], redactionApplied: true } })
  expect(report.navigationDropped).toEqual({ outline: true, links: true })
})

test('only links, or nothing to name, or no redaction: said as it is', async () => {
  const links = await document({ outline: false, link: true })
  expect((await preflightExport({ original: links.original, state: { pages: links.pages, overlays: [], redactionApplied: true } })).navigationDropped).toEqual({ outline: false, links: true })
  const plain = await document({ outline: false, link: false })
  expect((await preflightExport({ original: plain.original, state: { pages: plain.pages, overlays: [], redactionApplied: true } })).navigationDropped).toBeUndefined()
  const kept = await document({ outline: true, link: true })
  expect((await preflightExport({ original: kept.original, state: { pages: kept.pages, overlays: [] } })).navigationDropped).toBeUndefined()
})
