// Text PDF.js gives otherwise than it is drawn: a page that becomes an image is read by no check, so the bar itself must
// cover the word. The word is drawn in red, and no red may be left.
import { describe, expect, it } from 'vitest'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { searchDocument } from '../../src/core/search'
import { pageGlyphs, snapToText, textCoverage, type GlyphBox } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv, openView } from './redactionEnv'

const HEBREW = { '#': '\u05d0', '%': '\u05d1', '$': '\u05d2', '&': '\u05d3' }
const hex = (text: string) => [...text].map(char => char.charCodeAt(0).toString(16).padStart(4, '0')).join('')
/** `unicode`: what single characters are read as. `image`: something the remover cannot follow makes the page an image. */
async function page(content: string, unicode: Record<string, string>, image: boolean) {
  const doc = await PDFDocument.create(), sheet = doc.addPage([600, 400]), font = await doc.embedFont(StandardFonts.Helvetica)
  await doc.flush()
  const all = Array.from({ length: 95 }, (_, n) => String.fromCharCode(32 + n)), dict = doc.context.lookup(font.ref) as never as { set(k: PDFName, v: unknown): void }
  const lines = all.map(char => `<${hex(char).slice(2)}> <${hex(unicode[char] ?? char)}>`).join('\n')
  dict.set(PDFName.of('ToUnicode'), doc.context.register(doc.context.stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 95 beginbfchar\n${lines}\nendbfchar endcmap end end`)))
  sheet.node.setFontDictionary(PDFName.of('F'), font.ref)
  sheet.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(`${content}${image ? ' /Missing Do' : ''}`)))
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
async function red(bytes: Uint8Array) {
  const view = await openView(bytes, 144), image = await loadImage(Buffer.from((await view.rasterize(0, [])).png)), canvas = createCanvas(image.width, image.height), context = canvas.getContext('2d')
  await view.destroy(); context.drawImage(image, 0, 0)
  const { data } = context.getImageData(0, 0, image.width, image.height)
  let count = 0
  for (let n = 0; n < data.length; n += 4) if (data[n] > 150 && data[n + 1] < 110 && data[n + 2] < 110) count++
  return count
}
async function redact(bytes: Uint8Array, query: string) {
  const pages = await inspectPages(bytes, 'original'), view = await openView(bytes), size = await view.size(0), read = await view.text(0)
  await view.destroy()
  const hits = searchDocument([{ pageIndex: 0, fragments: read }], query)
  expect(hits.length).toBeGreaterThan(0)
  const marks = redactionMarks([], hits.map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs: pageGlyphs(read, size) })), 'black')
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks } as never, nodeEnv(144))
  return { bytes: new Uint8Array(result.source.bytes), plan: result.plans[0].kind }
}
const RED = '1 0 0 rg', BLACK = '0 g'

describe.each([['as it comes', false], ['on a page that becomes an image', true]])('a word PDF.js reads otherwise than it is drawn (%s)', (_, image) => {
  it.each<[string, string, string, Record<string, string>]>([
    ['angle brackets PDF.js drops from a line read right to left', `BT /F 12 Tf 50 300 Td (<) Tj ${RED} (willi@web.de) Tj ${BLACK} (> #%$#%$#%$#%$#%$#%$) Tj ET`, 'willi', HEBREW],
    ['Hebrew with a bracket before it', `BT /F 12 Tf 50 300 Td (#%$#%$ < \\) ) Tj ${RED} (Willi) Tj ${BLACK} ET`, 'Willi', HEBREW],
    ['a line that starts left of the page, widely spaced', `BT /F 12 Tf 3 Tc -60 300 Td (abcdefgh Herr ) Tj ${RED} (Willi) Tj ${BLACK} ET`, 'W i l l i', {}],
    ['the same twice on the page, so that neither place is certain', `BT /F 12 Tf 1 Tc -60 300 Td (abcdefgh Herr ) Tj ${RED} (Willi) Tj 0 -40 Td (abcdefgh Herr ) Tj (Willi) Tj ${BLACK} ET`, 'Willi', {}],
    ['a line that starts left of the page, with gaps', `BT /F 12 Tf -60 300 Td [(ab) -300 (cd) -300 (ef) -300 (gh) -300 ( Herr )] TJ ${RED} (Willi) Tj ${BLACK} ET`, 'Willi', {}],
    ['hyphens that are also soft hyphens', `BT /F 12 Tf 50 300 Td (A~B~C~D ) Tj ${RED} (Willi) Tj ${BLACK} ( geht heim) Tj ET`, 'Willi', { '~': '-\u00ad' }],
    ['letters with a mark that joins nothing', `BT /F 12 Tf 50 300 Td (A~B~C~ ) Tj ${RED} (Willi) Tj ${BLACK} ( geht heim) Tj ET`, 'Willi', { '~': 'e\u200c' }],
    ['a sum among Hebrew signs', `BT /F 12 Tf 50 300 Td (iiiiiiii #% < 5 mmmmmmmm ) Tj ${RED} (Willi) Tj ${BLACK} ( geht) Tj ET`, 'Willi', HEBREW],
  ])('%s', async (_, content, query, unicode) => {
    const bytes = await page(content, unicode, image)
    expect(await red(bytes)).toBeGreaterThan(100)
    const result = await redact(bytes, query)
    if (image) expect(result.plan).toBe('raster')
    expect(await red(result.bytes)).toBe(0)
  }, 20_000)
})

it('a word in a Type 3 font drawn upside down in its own units, set at size 1', async () => {
  const doc = await PDFDocument.create(), sheet = doc.addPage([600, 400]), codes = [...'Willi'].map(char => char.charCodeAt(0)), kinds = [...new Set(codes)]
  const procs = Object.fromEntries(kinds.map(code => [`g${code}`, doc.context.register(doc.context.stream('50 0 d0 0 0 40 -70 re f'))]))
  const differences = kinds.flatMap(code => [code, `g${code}`])
  sheet.node.setFontDictionary(PDFName.of('F'), doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, -70, 50, 0], FontMatrix: [.01, 0, 0, -.01, 0, 0], CharProcs: procs, Encoding: { Type: 'Encoding', Differences: differences }, FirstChar: 0, LastChar: 255, Widths: Array.from({ length: 256 }, () => 50),
    ToUnicode: doc.context.register(doc.context.stream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange ${kinds.length} beginbfchar ${kinds.map(code => `<${code.toString(16)}> <00${code.toString(16)}>`).join('\n')} endbfchar endcmap end end`)), Resources: {} } as never)))
  sheet.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(`BT ${RED} /F 1 Tf 12 0 0 12 50 300 Tm (Willi) Tj ET`)))
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
  expect(await red(bytes)).toBeGreaterThan(100)
  expect(await red((await redact(bytes, 'Willi')).bytes)).toBe(0)
}, 20_000)

describe('slanted words with a letter too thin to touch', () => {
  const letter = (left: number, right: number): GlyphBox => ({ left, right, top: 10, bottom: 20, word: 1, line: { left, right, top: 10, bottom: 20, angle: 45 } })
  const word = [letter(0, 6), letter(6, 12), letter(12, 12.1)]
  it('grow the frame once over the whole word', () => {
    const snapped = snapToText({ left: 1, right: 5, top: 12, bottom: 18 }, word)
    expect(snapped).toMatchObject({ left: 0, right: 12, top: 10, bottom: 20 })
    expect(textCoverage(snapped, word).cut).toBeNull()
  })
  it('still count as cut when that letter lies outside', () => {
    expect(textCoverage({ left: -1, right: 11.8, top: 9, bottom: 21 }, [letter(0, 6), letter(6, 11.8), letter(14, 14.1)]).cut).toBe('word')
  })
  it('end at the edge of the page', async () => {
    let marked = 0
    for (let x = 560; x < 600; x += .5) {
      const s = Math.SQRT1_2, bytes = await page(`BT /F 12 Tf ${s} ${s} ${-s} ${s} ${x} 300 Tm (Herr Meier) Tj ET`, {}, false), view = await openView(bytes), size = await view.size(0), read = await view.text(0)
      await view.destroy()
      const hits = searchDocument([{ pageIndex: 0, fragments: read }], 'Mei')
      marked += redactionMarks([], hits.map(hit => ({ pageId: 'p', size, polygons: hit.polygons, glyphs: pageGlyphs(read, size) })), 'black').length
    }
    expect(marked).toBeGreaterThan(0)
  })
})
