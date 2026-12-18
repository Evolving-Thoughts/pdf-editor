// T38 review: putting a correction back into its origin must not remove content another page still shows.
import { expect, test } from 'vitest'
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, PDFRef, StandardFonts } from 'pdf-lib'
import { inspectPageSource, previewPageSource } from '../../src/core/sourceText/mixedPdf'
import { exportPageDocument, inspectPages } from '../../src/core/pdf/pageOperations'
import { sourceRevision } from '../../src/core/sourceText/revision'
import type { DocumentPage, PageSource } from '../../src/core/pages'

const PARAGRAPH = 'Please fill in this form carefully and sign it.\nAll fields marked with a star are required.'

/** Two pages showing the same content: one /Contents array object, or one stream, used by both. */
async function sharedContents(kind: 'array' | 'stream') {
  const draft = await PDFDocument.create(), font = await draft.embedFont(StandardFonts.Helvetica)
  draft.addPage([595, 842]).drawText(PARAGRAPH, { x: 50, y: 760, font, size: 12, lineHeight: 16 })
  draft.addPage([595, 842])
  const doc = await PDFDocument.load(await draft.save())
  const [first, second] = doc.getPages(), ctx = doc.context
  const value = ctx.lookup(first.node.get(PDFName.of('Contents')))
  const refs = value instanceof PDFArray ? value.asArray().filter((v): v is PDFRef => v instanceof PDFRef) : [first.node.get(PDFName.of('Contents')) as PDFRef]
  const text = refs.map(ref => new TextDecoder('latin1').decode(decodePDFRawStream(ctx.lookup(ref) as PDFRawStream).decode())).join('\n')
  const contents = ctx.register(kind === 'array' ? ctx.obj(refs) : ctx.stream(text))
  first.node.set(PDFName.of('Contents'), contents)
  second.node.set(PDFName.of('Contents'), contents)
  second.node.set(PDFName.of('Resources'), first.node.get(PDFName.of('Resources'))!)
  return doc.save({ useObjectStreams: false })
}
async function corrected(bytes: Uint8Array) {
  const analysis = await inspectPageSource(bytes, 0), run = analysis.runs.find(r => r.paragraph)!
  const selection = { digest: analysis.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' as const }
  const revision = await previewPageSource(bytes, selection, run.paragraph!.text.replace('carefully', 'well'))
  const pages = await inspectPages(bytes, 'shared.pdf'), state = { overlays: [], pages, pageSources: [] as PageSource[] }
  sourceRevision(state, pages[0].id, revision.slice().buffer as ArrayBuffer).apply(state)
  return { pages: state.pages as DocumentPage[], sources: state.pageSources }
}
const textOf = async (bytes: Uint8Array, index: number) => (await inspectPageSource(bytes, index)).runs.map(r => r.text).join(' ')

for (const kind of ['array', 'stream'] as const) {
  test(`a correction keeps the content another page shares with it (${kind}), in the kept tree`, async () => {
    const bytes = await sharedContents(kind)
    expect(await textOf(bytes, 1)).toContain('carefully')
    const { pages, sources } = await corrected(bytes)
    const out = await exportPageDocument(bytes, sources, pages, [])
    expect(await textOf(out, 0)).toContain('well')
    expect(await textOf(out, 1)).toContain('carefully')
  })

  test(`a correction keeps the content another page shares with it (${kind}), when pages are rebuilt`, async () => {
    const bytes = await sharedContents(kind)
    const { pages, sources } = await corrected(bytes)
    const out = await exportPageDocument(bytes, sources, [pages[1], pages[0]], [])
    expect(await textOf(out, 0)).toContain('carefully')
    expect(await textOf(out, 1)).toContain('well')
  })
}

test('a corrected page loses its embedded thumbnail: it would still show the old text (Gemini review 12)', async () => {
  const draft = await PDFDocument.create(), font = await draft.embedFont(StandardFonts.Helvetica)
  draft.addPage([595, 842]).drawText(PARAGRAPH, { x: 50, y: 760, font, size: 12, lineHeight: 16 })
  draft.addPage([595, 842])
  for (const [index, page] of draft.getPages().entries())
    page.node.set(PDFName.of('Thumb'), draft.context.register(draft.context.stream(`ALTES-BILD-${index}`, { Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })))
  const bytes = await draft.save({ useObjectStreams: false })
  const { pages, sources } = await corrected(bytes)
  for (const order of [[0, 1], [1, 0]]) {
    const out = await PDFDocument.load(await exportPageDocument(bytes, sources, order.map(index => pages[index]), []))
    const thumbs = out.getPages().map(page => page.node.has(PDFName.of('Thumb')))
    // The corrected page has none; the untouched one keeps its own.
    expect(thumbs).toEqual(order.map(index => index === 1))
    // Codex council 5: the image itself goes too, not only the entry; the untouched page's stays.
    expect(imagesIn(out)).toEqual(['ALTES-BILD-1'])
  }
  // Kept beside an uncorrected copy, the correction stays its own file: no thumbnail there either.
  const copy: DocumentPage = { ...pages[0], id: 'copy', sourceId: 'original', revisionOf: undefined }
  const both = await PDFDocument.load(await exportPageDocument(bytes, sources, [pages[0], copy], []))
  expect(both.getPages().map(page => page.node.has(PDFName.of('Thumb')))).toEqual([false, true])
  expect(imagesIn(both)).toEqual(['ALTES-BILD-0'])
})
/** The thumbnail images a document still holds, whether a page refers to them or not. */
function imagesIn(doc: PDFDocument) {
  return doc.context.enumerateIndirectObjects().flatMap(([, object]) => {
    if (!(object instanceof PDFRawStream)) return []
    const text = new TextDecoder('latin1').decode(decodePDFRawStream(object).decode())
    return text.startsWith('ALTES-BILD') ? [text] : []
  })
}
