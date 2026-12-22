import { expect, test } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { composePages, exportPageDocument, inspectPages, preparePages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv } from './redactionEnv'
import { sourceRevision } from './singleCommands'

const key = PDFName.of
const labelsOf = async (bytes: Uint8Array) => {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 }), labels = await (await task.promise).getPageLabels()
  await task.destroy()
  return labels
}
/** i, ii, iii, 1, 2, Anhang A-3: a number tree with children. */
async function labelled() {
  const doc = await PDFDocument.create()
  for (let index = 0; index < 6; index++) doc.addPage([200, 200]).drawText(`Seite ${index}`, { x: 20, y: 150, size: 12 })
  const kid = doc.context.register(doc.context.obj({ Limits: [0, 3], Nums: [0, { S: 'r' }, 3, { S: 'D' }] }))
  const last = doc.context.register(doc.context.obj({ Limits: [5, 5], Nums: [5, { S: 'D', P: PDFString.of('Anhang Geheim-'), St: 3 }] }))
  doc.catalog.set(key('PageLabels'), doc.context.obj({ Kids: [kid, last] }))
  const bytes = await doc.save({ useObjectStreams: false })
  return { bytes, pages: await inspectPages(bytes, 'a.pdf') }
}
async function plain() {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  return preparePages(await doc.save(), 'b.pdf')
}

test('moved, deleted and extracted pages keep the label they had', async () => {
  const { bytes, pages } = await labelled()
  expect(await labelsOf(bytes)).toEqual(['i', 'ii', 'iii', '1', '2', 'Anhang Geheim-3'])
  expect(await labelsOf(await composePages(bytes, [], [pages[0], pages[2], pages[3], pages[4], pages[5]]))).toEqual(['i', 'iii', '1', '2', 'Anhang Geheim-3'])
  expect(await labelsOf(await composePages(bytes, [], [pages[5], pages[0], pages[1]]))).toEqual(['Anhang Geheim-3', 'i', 'ii'])
  expect(await labelsOf(await exportPageDocument(bytes, [], pages, [], { pageId: [pages[2].id] }))).toEqual(['iii'])
})

test('an inserted page without labels shows its position; without any labels none are written', async () => {
  const { bytes, pages } = await labelled(), other = await plain()
  expect(await labelsOf(await composePages(bytes, [other.source], [pages[0], ...other.pages, pages[1]]))).toEqual(['i', '2', 'ii'])
  const base = await plain()
  expect(await labelsOf(await composePages(new Uint8Array(base.source.bytes), [other.source], [...other.pages, ...base.pages.map(page => ({ ...page, sourceId: 'original' }))]))).toBeNull()
})

test('a corrected page keeps its label', async () => {
  const { bytes, pages } = await labelled(), state = { overlays: [], pages: [...pages], pageSources: [] }
  sourceRevision(state, pages[1].id, bytes.slice().buffer).apply(state)
  expect(await labelsOf(await composePages(bytes, state.pageSources, [state.pages[1], state.pages[0]]))).toEqual(['ii', 'i'])
})

test('a redacted file keeps the numbers without the prefix, also on a page that became an image', async () => {
  const { bytes, pages } = await labelled(), area = { x: 15, y: 145, width: 90, height: 30, fill: 'black' as const }
  const doc = await PDFDocument.load(bytes)
  doc.getPage(1).node.normalize()
  doc.getPage(1).node.addContentStream(doc.context.register(doc.context.flateStream('[3 3] 0 d 10 155 m 50 175 100 135 150 155 c S')))
  const run = await prepareRedaction(await doc.save({ useObjectStreams: false }), { overlays: [], pages, pageSources: [], redactions: [{ ...area, id: 'a', pageId: pages[1].id }, { ...area, id: 'b', pageId: pages[3].id }] }, nodeEnv(72))
  expect(run.plans.map(plan => plan.kind)).toEqual(['raster', 'precise'])
  const redacted = new Uint8Array(run.source.bytes)
  expect(await labelsOf(redacted)).toEqual(['i', 'ii', 'iii', '1', '2', '3'])
  expect(Buffer.from(redacted).toString('latin1')).not.toContain('Geheim')
})
