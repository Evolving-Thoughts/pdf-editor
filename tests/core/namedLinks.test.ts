import { expect, test } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString, type PDFObject } from 'pdf-lib'
import { composePages, exportPageDocument, inspectPages, preparePages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv } from './redactionEnv'
import { paint } from './layerFixture'
import { sourceRevision } from './singleCommands'

const key = PDFName.of

/** Page 1 links to pages 2 and 3 by every way a name can be written; the names stand in the tree and in the old dictionary. */
async function linked(label = 'Seite') {
  const doc = await PDFDocument.create(), pages = [1, 2, 3].map(() => doc.addPage([200, 200]))
  pages.forEach((page, index) => page.drawText(`${label} ${index + 1}`, { x: 20, y: 150, size: 12 }))
  const [, second, third] = pages
  const kid = doc.context.register(doc.context.obj({ Limits: [PDFString.of('kap.2'), PDFString.of('kap.3')], Names: [
    PDFString.of('kap.2'), [second.ref, 'XYZ', 10, 150, null],
    PDFString.of('kap.3'), doc.context.register(doc.context.obj({ D: [third.ref, 'FitH', 120] })),
  ] }))
  doc.catalog.set(key('Names'), doc.context.obj({ Dests: { Kids: [kid] } }))
  doc.catalog.set(key('Dests'), doc.context.obj({ alt: doc.context.obj({ D: [second.ref, 'Fit'] }) }))
  const link = (target: Record<string, unknown>) => pages[0].node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 50, 30], ...target } as never)))
  link({ Dest: PDFString.of('kap.2') })
  link({ A: { S: 'GoTo', D: PDFHexString.fromText('kap.3') } })
  link({ Dest: 'alt' })
  link({ A: { S: 'URI', URI: PDFString.of('https://example.org'), Next: { S: 'GoTo', D: PDFString.of('kap.2') } } })
  link({ Dest: PDFString.of('gibt es nicht') })
  const bytes = await doc.save({ useObjectStreams: false })
  return { bytes, pages: await inspectPages(bytes, 'a.pdf') }
}
/** Where the links of a page lead, as pdf.js resolves them (page number and kind of view). */
async function targets(bytes: Uint8Array, index = 0) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 }), pdf = await task.promise
  const found = await Promise.all((await (await pdf.getPage(index + 1)).getAnnotations()).map(async (annotation: { dest?: unknown; url?: string }) => {
    const dest = typeof annotation.dest === 'string' ? await pdf.getDestination(annotation.dest) : annotation.dest as unknown[] | undefined
    return dest ? [await pdf.getPageIndex(dest[0] as never) + 1, (dest[1] as { name: string }).name] : annotation.url ? 'url' : null
  }))
  await task.destroy()
  return found
}

test('links by name lead to the same page after pages moved, and look the same', async () => {
  const { bytes, pages } = await linked()
  expect(await targets(bytes)).toEqual([[2, 'XYZ'], [3, 'FitH'], [2, 'Fit'], 'url', null])
  const output = await composePages(bytes, [], [pages[2], pages[0], pages[1]])
  expect(await targets(output, 1)).toEqual([[3, 'XYZ'], [1, 'FitH'], [3, 'Fit'], 'url', null])
  expect((await paint(output, 1)).data).toEqual((await paint(bytes)).data)
  const doc = await PDFDocument.load(output), chained = doc.getPage(1).node.Annots()!.lookup(3, PDFDict).lookup(key('A'), PDFDict).lookup(key('Next'), PDFDict)
  expect(chained.get(key('D'))?.toString()).toContain(doc.getPage(2).ref.toString())
})

test('a name for a removed page loses its target like a direct link, and the page does not come back', async () => {
  const { bytes, pages } = await linked()
  const output = await exportPageDocument(bytes, [], pages, [], { pageId: [pages[0].id, pages[2].id] })
  expect(await targets(output)).toEqual([null, [2, 'FitH'], null, 'url', null])
  const doc = await PDFDocument.load(output)
  expect(doc.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFDict && object.get(key('Type'))?.toString() === '/Page')).toHaveLength(2)
})

test('the same name in two files leads into its own file', async () => {
  const { bytes, pages } = await linked(), other = await linked('Andere'), inserted = await preparePages(other.bytes, 'b.pdf')
  const output = await composePages(bytes, [inserted.source], [...pages, ...inserted.pages])
  expect((await targets(output)).slice(0, 3)).toEqual([[2, 'XYZ'], [3, 'FitH'], [2, 'Fit']])
  expect((await targets(output, 3)).slice(0, 3)).toEqual([[5, 'XYZ'], [6, 'FitH'], [5, 'Fit']])
})

test('a corrected page keeps its links by name', async () => {
  const { bytes, pages } = await linked(), state = { overlays: [], pages: [...pages], pageSources: [] }
  sourceRevision(state, pages[0].id, bytes.slice().buffer).apply(state)
  expect((await targets(await composePages(bytes, state.pageSources, [state.pages[1], state.pages[0], state.pages[2]]), 1)).slice(0, 2)).toEqual([[1, 'XYZ'], [3, 'FitH']])
})

test('a name for a page outside the page tree stays a dead link instead of bringing that page along', async () => {
  const { bytes } = await linked(), doc = await PDFDocument.load(bytes)
  const lost = doc.context.register(doc.context.obj({ Type: 'Page', Contents: doc.context.register(doc.context.flateStream('GELOESCHT')) as PDFObject }))
  doc.catalog.set(key('Dests'), doc.context.obj({ alt: [lost, 'Fit'] }))
  const changed = await doc.save({ useObjectStreams: false }), pages = await inspectPages(changed, 'a.pdf')
  const output = await PDFDocument.load(await composePages(changed, [], [...pages].reverse()))
  expect(output.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFDict && object.get(key('Type'))?.toString() === '/Page')).toHaveLength(3)
})

test('a page number as target becomes the page itself', async () => {
  const { bytes } = await linked(), doc = await PDFDocument.load(bytes)
  doc.catalog.set(key('Dests'), doc.context.obj({ alt: [PDFNumber.of(1), 'Fit'] }))
  const changed = await doc.save({ useObjectStreams: false }), pages = await inspectPages(changed, 'a.pdf')
  expect((await targets(await composePages(changed, [], [pages[1], pages[0], pages[2]]), 1))[2]).toEqual([1, 'Fit'])
})

test('a redacted file holds no name of a target', async () => {
  const { bytes, pages } = await linked()
  const run = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [{ id: 'm', pageId: pages[2].id, x: 15, y: 145, width: 60, height: 20, fill: 'black' }] }, nodeEnv())
  const doc = await PDFDocument.load(run.source.bytes)
  const everything = doc.context.enumerateIndirectObjects().map(([, object]) => object.toString()).join('\n')
  expect(everything).not.toMatch(/kap\.|\/alt|gibt es nicht|\/Dest|\/GoTo/)
  expect(everything.toUpperCase()).not.toContain(Buffer.from('kap.').toString('hex').toUpperCase())
})
