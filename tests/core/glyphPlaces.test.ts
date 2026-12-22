// Where each character of a line really starts, read from the glyphs as drawn: a redaction of a found word then ends at the
// words beside it instead of taking their first or last letter along.
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, StandardFonts, type PDFFont } from 'pdf-lib'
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
  const items = content.items.flatMap((item, n) => 'str' in item && item.str.trim() ? [{ text: item.str, at: found[n]?.map(share => share * item.width) }] : [])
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
  it('stay unknown where the drawn glyphs do not match the text', async () => {
    const { bytes } = await pdf(() => 'BT /F 20 Tf 50 300 Td (Willi) Tj ET')
    const task = getDocument({ data: bytes.slice(), verbosity: 0 }), page = await (await task.promise).getPage(1)
    const content = await page.getTextContent() as TextContent, list = await page.getOperatorList()
    const changed = (change: object) => ({ ...content, items: content.items.map(item => ({ ...item, ...change })) }) as TextContent
    expect(glyphPlaces(content, list, OPS, normalizeUnicode)[0]).toBeDefined()
    for (const change of [{ str: 'Walli' }, { width: 90 }, { transform: [20, 0, 0, 20, 51, 300] }]) expect(glyphPlaces(changed(change), list, OPS, normalizeUnicode)).toEqual([undefined])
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
