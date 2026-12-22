// Where each character of a line really starts, read from the glyphs as drawn: a redaction of a found word then ends at the
// words beside it instead of taking their first or last letter along.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import fontkit from '@pdf-lib/fontkit'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { PDFDict, PDFDocument, PDFName, StandardFonts, type PDFFont } from 'pdf-lib'
import { AnnotationMode, getDocument, normalizeUnicode, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import { glyphPlaces } from '../../src/core/pdf/glyphPlaces'
import { searchDocument } from '../../src/core/search'
import { pageGlyphs } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv, openView } from './redactionEnv'

/** A page with the content stream `make` returns; /F is a standard font. */
async function pdf(make: (font: PDFFont) => string, form?: { matrix: number[]; text: string }, standard = StandardFonts.Helvetica) {
  const doc = await PDFDocument.create(), page = doc.addPage([600, 400]), font = await doc.embedFont(standard)
  page.node.setFontDictionary(PDFName.of('F'), font.ref)
  if (form) page.node.setXObject(PDFName.of('X'), doc.context.register(doc.context.stream(form.text, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 400], Matrix: form.matrix, Resources: { Font: { F: font.ref } } })))
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(make(font))))
  return { bytes: new Uint8Array(await doc.save({ useObjectStreams: false })), font }
}
/** Each item's text with the places of its characters, in points from its start. */
async function places(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 }), page = await (await task.promise).getPage(1)
  const content = await page.getTextContent() as TextContent
  const found = glyphPlaces(content, await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE }), OPS, normalizeUnicode)
  const items = content.items.flatMap((item, n) => 'str' in item && item.str.trim() ? [{ text: item.str, at: found[n]?.starts?.map(share => share * found[n]!.width) }] : [])
  await task.destroy()
  return items
}
const expectClose = (actual: number[] | undefined, wanted: number[]) => { expect(actual).toHaveLength(wanted.length); wanted.forEach((value, n) => expect(actual![n]).toBeCloseTo(value, 1)) }

describe('places of the characters', () => {
  const start = (font: PDFFont, text: string, size: number) => Array.from({ length: text.length + 1 }, (_, n) => [...text.slice(0, n)].reduce((sum, char) => sum + font.widthOfTextAtSize(char, size), 0))
  it('follow the widths of the font', async () => {
    const { bytes, font } = await pdf(() => 'BT /F 20 Tf 50 300 Td (Willi im Wald) Tj ET')
    const [item] = await places(bytes)
    expectClose(item.at, start(font, 'Willi im Wald', 20))
  })
  it('count letter and word spacing, scaling and kerning', async () => {
    const { bytes, font } = await pdf(() => 'BT /F 20 Tf 1 Tc 4 Tw 80 Tz 50 300 Td [(Wi) -40 (l a)] TJ ET')
    const [{ text, at }] = await places(bytes), w = (char: string) => font.widthOfTextAtSize(char, 20)
    expect(text).toBe('Wil a')
    const l = (w('W') + 1 + w('i') + 1 + .8) * .8, a = l + (w('l') + 1 + w(' ') + 5) * .8
    // The space begins where the letter before it ends.
    expectClose(at, [0, (w('W') + 1) * .8, l, l + w('l') * .8, a, a + w('a') * .8])
  })
  it('hold in turned text and in forms with a matrix of their own', async () => {
    const { bytes, font } = await pdf(() => 'q BT /F 10 Tf 0 1 -1 0 300 50 Tm (Will) Tj ET Q q 1 0 0 1 20 0 cm /X Do Q', { matrix: [2, 0, 0, 2, 0, 0], text: 'BT /F 10 Tf 20 100 Td (Wald) Tj ET' })
    const items = await places(bytes)
    expectClose(items.find(i => i.text === 'Will')?.at, start(font, 'Will', 10))
    expectClose(items.find(i => i.text === 'Wald')?.at, start(font, 'Wald', 20))
  })
  it('take the whole line where the drawn glyphs do not match the text', async () => {
    const { bytes } = await pdf(() => 'BT /F 20 Tf 50 300 Td (Willi) Tj ET')
    const task = getDocument({ data: bytes.slice(), verbosity: 0 }), page = await (await task.promise).getPage(1)
    const content = await page.getTextContent() as TextContent, list = await page.getOperatorList()
    const changed = (change: object) => ({ ...content, items: content.items.map(item => ({ ...item, ...change })) }) as TextContent
    expect(glyphPlaces(content, list, OPS, normalizeUnicode)[0]).toBeDefined()
    expect(glyphPlaces(changed({ str: 'Walli' }), list, OPS, normalizeUnicode)).toEqual([expect.objectContaining({ unsure: true, x: 50, spans: Array.from({ length: 5 }, () => [0, 1]) })])
    // PDF.js may lose its place or measure short; what was drawn counts.
    expect(glyphPlaces(changed({ width: 9, transform: [20, 0, 0, 20, 51, 300] }), list, OPS, normalizeUnicode)).toEqual(glyphPlaces(content, list, OPS, normalizeUnicode))
    await task.destroy()
  })
})

describe('a found word goes without a letter of its neighbours', () => {
  // Times, where the measuring font is a Helvetica: as a share of the line's width measured there, letters are off by up to their own width.
  it.each(['folgender', 'Willi', 'BMW'])('%s', async word => {
    const line = 'illi lill mimm sondern folgender Willi und BMW jjj iii lllll iiiii'
    const { bytes } = await pdf(() => `BT /F 9 Tf 30 300 Td (${line}) Tj ET`, undefined, StandardFonts.TimesRoman)
    const view = await openView(bytes), size = await view.size(0), read = await view.text(0)
    await view.destroy()
    const pages = await inspectPages(bytes, 'original')
    const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments: read }], word, { wholeWords: true }).map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs: pageGlyphs(read, size) })), 'black')
    const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks } as never, nodeEnv())
    expect(result.plans.map(p => p.kind)).toEqual(['precise'])
    const after = await openView(new Uint8Array(result.source.bytes)), text = (await after.text(0)).map(f => f.text).join(' ').replace(/\s+/g, ' ').trim()
    await after.destroy()
    expect(text).toBe(line.replace(`${word} `, ''))
  })
})

describe('nothing of a word stays where PDF.js measures its text wrongly', () => {
  /** Helvetica with widths and a reading of its own for „-“ and „~“. */
  async function page(content: string, reads: Record<string, string>, widths: Record<string, number> = {}) {
    const doc = await PDFDocument.create(), sheet = doc.addPage([600, 400]), helvetica = await doc.embedFont(StandardFonts.Helvetica)
    const codes = Array.from({ length: 95 }, (_, n) => String.fromCharCode(32 + n)), hex = (code: number, digits: number) => code.toString(16).padStart(digits, '0')
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange ${codes.length} beginbfchar ${codes.map(char => `<${hex(char.charCodeAt(0), 2)}> <${hex((reads[char] ?? char).charCodeAt(0), 4)}>`).join('\n')} endbfchar endcmap end end`
    const font = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 126,
      Widths: codes.map(char => widths[char] ?? helvetica.widthOfTextAtSize(char, 1000)), ToUnicode: doc.context.register(doc.context.stream(cmap)),
      FontDescriptor: doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Helvetica', Flags: 32, FontBBox: [-166, -225, 1000, 931], ItalicAngle: 0, Ascent: 718, Descent: -207, CapHeight: 718, StemV: 88 })) }))
    sheet.node.setFontDictionary(PDFName.of('F'), font)
    sheet.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
    return new Uint8Array(await doc.save({ useObjectStreams: false }))
  }
  async function redacted(bytes: Uint8Array, word: string, keep?: 'initials') {
    const view = await openView(bytes), size = await view.size(0), read = await view.text(0), pages = await inspectPages(bytes, 'original')
    await view.destroy()
    const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments: read }], word).map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs: pageGlyphs(read, size), ...(keep ? { keep } : {}) })), 'black')
    expect(marks.length).toBeGreaterThan(0)
    const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks } as never, nodeEnv())
    expect(result.plans.map(p => p.kind)).toEqual(['precise'])
    const after = await openView(new Uint8Array(result.source.bytes)), text = (await after.text(0)).map(f => f.text).join(' ').replace(/\s+/g, ' ').trim()
    await after.destroy()
    return text
  }
  it('drawn hyphens read as soft hyphens', async () => {
    expect(await redacted(await page('BT /F 12 Tf 50 300 Td (Tel 030-12-34-56 ja) Tj ET', { '-': '\u00ad' }), '030123456')).toBe('Tel ja')
    expect(await redacted(await page('BT /F 12 Tf 50 300 Td (Karl-Heinz-Peter kam) Tj ( und Willi ging) Tj ET', { '-': '\u00ad' }), 'Willi')).toMatch(/^Karl\s?Heinz\s?Peter kam und ging$/)
  })
  // Text that is not drawn letter by letter in a row (right to left, a letter set back) must not lose the place of what follows.
  it.each([['(A-B-C ) Tj /F 11 Tf (#%$ ) Tj', 'Hebrew'], ['(Tel 03-04-05 ) Tj [(.) 190 (, )] TJ', 'a letter set back']])('soft hyphens, then %s (%s)', async before => {
    for (const name of ['Peter', 'Willi', 'Albert']) for (const after of ['', ' geht heim']) {
      const bytes = await page(`BT /F 12 Tf 50 300 Td ${before} /F 12 Tf (${name}${after}) Tj ET`, { '-': '\u00ad', '#': '\u05d0', '%': '\u05d1', '$': '\u05d2' })
      // Every letter of the name is gone, every other one stays.
      const small = (text: string) => text.replace(/[^a-z]/g, '')
      expect(small(await redacted(bytes, name))).toBe(small((before.includes('Tel') ? 'el' : '') + after))
    }
  })
  it.each([['(#%$ ) Tj ( im ZZ) Tj', 'im', /^[^a-z]*ZZ[^a-z]*$/], ['(A--B ) Tj (#%$ ) Tj ( Albert #% ZZ) Tj', 'Albert', /^[^a-z]*ZZ[^a-z]*$/], ['(#%$ ) Tj (Willi und Peter ) Tj (%# ) Tj', 'Willi', /und Peter/], ['(#%$ %## $%) Tj', '\u05d2\u05d1\u05d0', /^(?!.*\u05d2\u05d1\u05d0)(?=.*\u05d1)/]])('a word in one item with right-to-left text goes whole: %s', async (shown, word, left) => {
    expect(await redacted(await page(`BT /F 12 Tf 50 300 Td ${shown} ET`, { '-': '\u00ad', '#': '\u05d0', '%': '\u05d1', '$': '\u05d2' }), word)).toMatch(left)
  })
  // Its glyphs are measured by a matrix of the font's own, which the operator list does not hold.
  it.each([.01, .001, .0005])('a Type 3 font with a matrix of %s: the word goes whole', async scale => {
    const doc = await PDFDocument.create(), sheet = doc.addPage([600, 400]), glyphs = [...'Heriwlgt '], em = 1 / scale
    const widths = glyphs.map((_, n) => (.25 + n * .02) * em)
    const procs = doc.context.obj(Object.fromEntries(glyphs.map((char, n) => [`g${char}`, doc.context.register(doc.context.stream(`${widths[n]} 0 0 0 ${widths[n]} ${.7 * em} d1 0 0 ${widths[n] * .9} ${.7 * em} re f`))])))
    const codes = glyphs.map(char => char.charCodeAt(0))
    const all = Array.from({ length: 256 }, (_, code) => widths[codes.indexOf(code)] ?? 0), differences = codes.flatMap((code, n) => [code, PDFName.of(`g${glyphs[n]}`)])
    const hex = (code: number, digits: number) => code.toString(16).padStart(digits, '0')
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange ${codes.length} beginbfchar ${codes.map(code => `<${hex(code, 2)}> <${hex(code, 4)}>`).join('\n')} endbfchar endcmap end end`
    sheet.node.setFontDictionary(PDFName.of('F'), doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, .4 * em, .7 * em], FontMatrix: [scale, 0, 0, scale, 0, 0], CharProcs: procs, Encoding: { Type: 'Encoding', Differences: differences },
      FirstChar: 0, LastChar: 255, Widths: all, ToUnicode: doc.context.register(doc.context.stream(cmap)), Resources: {} } as never)))
    sheet.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('BT /F 12 Tf 1 0 0 1 50 300 Tm (Herr) Tj 1 0 0 1 100 300 Tm (will) Tj 1 0 0 1 150 300 Tm (geht) Tj 1 0 0 1 50 250 Tm (Heeeeeri will itgg) Tj ET')))
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
    expect(await redacted(bytes, 'will')).toBe('Herr geht Heeeeeri itgg')
  })
  it('text whose drawn place is not found is checked by the measure its area came from, and becomes an image when a letter is left', async () => {
    const bytes = await page('BT /F 12 Tf 50 300 Td (A-B-C ) Tj /F 11 Tf (#%$ ) Tj /F 12 Tf (Peter) Tj ET', { '-': '\u00ad', '#': '\u05d0', '%': '\u05d1', '$': '\u05d2' }), pages = await inspectPages(bytes, 'original'), env = nodeEnv()
    const view = await openView(bytes), size = await view.size(0), read = (await view.text(0, true)).map(fragment => ({ ...fragment, unplaced: true }))
    await view.destroy()
    const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments: read }], 'Peter').map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs: pageGlyphs(read, size) })), 'black')
    let opened = 0
    const lost = nodeEnv(undefined, { open: async file => { const real = await env.open(file); return opened++ ? real : { ...real, text: async () => read } } })
    const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks } as never, lost)
    expect(result.plans.map(p => p.kind)).toEqual(['raster'])
  })
  it('a negative font size', async () => {
    expect(await redacted(await page('BT /F -12 Tf -1 0 0 -1 50 300 Tm (Herr Willi drin im Haus) Tj ET', {}), 'Willi')).toBe('Herr drin im Haus')
  })
  it('an accent with a width of its own', async () => {
    const line = 'Hier steht eine lange Zeile mit Text und am Ende der Name Willi'
    expect(await redacted(await page(`BT /F 12 Tf 50 300 Td (A~nne O~zil ${line}) Tj ET`, { '~': '\u0308' }, { '~': 333 }), 'Willi')).toMatch(/der Name$/)
  })
  it.each(['Willi', 'Anne'])('keeps the accent with its initial and nothing more (%s)', async name => {
    const [first, ...rest] = name
    expect((await redacted(await page(`BT /F 11 Tf 50 300 Td (Herr ${first}~${rest.join('')} geht) Tj ET`, { '~': '\u0308' }, { '~': 0 }), rest.join(''), 'initials')).normalize('NFD').replace(/\u0308/g, '')).toBe(`Herr ${first} geht`)
  })
})

describe('characters written one below the other', () => {
  /** „KONTO MEIER ENDE“ downwards from 300/350, 12 pt, in a font that says so (as Japanese and Chinese files do). */
  async function page(metrics?: { DW2?: number[]; W2?: number[] }) {
    const doc = await PDFDocument.create()
    doc.registerFontkit(fontkit)
    const font = await doc.embedFont(readFileSync('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'), { subset: false }), sheet = doc.addPage([600, 400])
    sheet.drawText('KONTO MEIER ENDE', { x: 300, y: 350, size: 12, font })
    await doc.flush()
    const dict = doc.context.lookup(font.ref, PDFDict)
    dict.set(PDFName.of('Encoding'), PDFName.of('Identity-V'))
    for (const [key, value] of Object.entries(metrics ?? {})) (dict.lookup(PDFName.of('DescendantFonts')) as unknown as { lookup(n: number, type: typeof PDFDict): PDFDict }).lookup(0, PDFDict).set(PDFName.of(key), doc.context.obj(value))
    return new Uint8Array(await doc.save({ useObjectStreams: false }))
  }
  it.each<[string, { DW2?: number[]; W2?: number[] } | undefined, number, number]>([['usual', undefined, 12, 294], ['set wider', { DW2: [880, -1500] }, 18, 294],
    ['drawn left of the line', { W2: [0, 3000, -1000, 1000, 880] }, 12, 288], ['drawn right of the line', { W2: [0, 3000, -1000, 0, 880] }, 12, 300]])('are covered where they stand, and the words above and below stay (%s)', async (_, metrics, step, left) => {
    const bytes = await page(metrics), view = await openView(bytes), size = await view.size(0), read = await view.text(0), pages = await inspectPages(bytes, 'original')
    expect(read.some(fragment => fragment.unplaced)).toBe(false)
    const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments: read }], 'MEIER').map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs: pageGlyphs(read, size) })), 'black')
    const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks } as never, nodeEnv())
    await view.destroy()
    // The check reads no font that writes downwards: the page becomes an image, and only the place of the bar hides the word.
    expect(result.plans[0].kind).toBe('raster')
    const after = await openView(new Uint8Array(result.source.bytes), 72), image = await loadImage(Buffer.from((await after.rasterize(0, [])).png)), canvas = createCanvas(600, 400), context = canvas.getContext('2d')
    await after.destroy()
    context.drawImage(image, 0, 0)
    /** The share of dark pixels where the characters `from` to `to` stand. */
    const dark = (from: number, to: number) => {
      const { data } = context.getImageData(left, 50 + Math.ceil(from * step), 12, Math.floor((to - from) * step - (step - 12))), values = data.filter((_, n) => n % 4 === 0)
      return values.filter(value => value < 128).length / values.length
    }
    expect(dark(6, 11)).toBeGreaterThan(.98)
    for (const [from, to] of [[0, 5], [12, 16]]) { expect(dark(from, to)).toBeGreaterThan(.03); expect(dark(from, to)).toBeLessThan(.4) }
  })
  it('are covered down to their foot where they stand closer than they are high', async () => {
    const view = await openView(await page({ DW2: [880, -500] })), size = await view.size(0), glyphs = pageGlyphs(await view.text(0), size)
    await view.destroy()
    for (const glyph of glyphs) expect(glyph.bottom - glyph.top).toBeCloseTo(12, 1)
  })
})
