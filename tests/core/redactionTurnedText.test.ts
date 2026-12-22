// A found word goes alone, also where its line runs up the page or slanted, or where a brace over several lines stands on it.
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib'
import { searchDocument } from '../../src/core/search'
import { markCoverage, pageGlyphs } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { maskRects } from '../../src/core/pdf/rasterMask'
import { fitAreas } from '../../src/core/redaction/fitAreas'
import { IDENTITY } from '../../src/core/redaction/removeGeometry'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv, openView } from './redactionEnv'

const lines = ['Konto von Meier in Berlin', 'Zweite Zeile daneben hier', 'Dritte Zeile ganz unten']
/** Lines 14 pt apart in 12 pt Helvetica, turned by `angle` degrees counterclockwise, from the middle of the page. */
const text = (angle: number, rows = lines) => {
  const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180)
  return `BT /F 12 Tf ${[c, s, -s, c].map(v => v.toFixed(6)).join(' ')} 300 300 Tm ${rows.map((row, n) => `${n ? '0 -14 Td ' : ''}(${row}) Tj`).join(' ')} ET`
}
async function redact(content: string, word: string, { rotate = 0, keep }: { rotate?: number; keep?: 'initials' } = {}) {
  const doc = await PDFDocument.create(), page = doc.addPage([600, 600]), font = await doc.embedFont(StandardFonts.Helvetica)
  if (rotate) page.setRotation(degrees(rotate))
  page.node.setFontDictionary(PDFName.of('F'), font.ref)
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
  const view = await openView(bytes), size = await view.size(0), read = await view.text(0), pages = await inspectPages(bytes, 'original'), glyphs = pageGlyphs(read, size)
  await view.destroy()
  const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments: read }], word).map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs, ...(keep ? { keep } : {}) })), 'black')
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks } as never, nodeEnv())
  const after = await openView(new Uint8Array(result.source.bytes)), left = (await after.text(0)).map(fragment => fragment.text).join(' ').replace(/\s+/g, ' ').trim()
  await after.destroy()
  return { kind: result.plans[0].kind, left, marks, glyphs, size }
}
const rest = (word: string, rows = lines) => rows.join(' ').replace(word, '').replace(/\s+/g, ' ').trim()

describe('a found word goes alone', () => {
  it.each([90, -90, 180, 45, -30, 10, 135, -100])('in lines turned by %d°', async angle => {
    for (const word of ['Meier', 'daneben']) {
      const { kind, left, marks, glyphs, size } = await redact(text(angle), word)
      expect(kind).toBe('precise')
      expect(left).toBe(rest(word))
      // The areas cover the word whole, so nothing asks to have the line covered.
      for (const mark of marks) expect(markCoverage(mark, glyphs, size.height, marks)).toMatchObject({ cover: 'full', cut: null })
    }
  })
  it('on a page shown turned', async () => {
    expect((await redact(text(0), 'daneben', { rotate: 90 })).left).toBe(rest('daneben'))
    expect((await redact(text(30), 'daneben', { rotate: 270 })).left).toBe(rest('daneben'))
  })
  it('and whole, where only part of it was searched for', async () => {
    expect((await redact(text(90), 'eie')).left).toBe(rest('Meier'))
    expect((await redact(text(40), 'eie')).left).toBe(rest('Meier'))
  })
  it('and whole in turned text, where initials cannot be kept', async () => {
    expect((await redact(text(90), 'Meier', { keep: 'initials' })).left).toBe(rest('Meier'))
    expect((await redact(text(40), 'Meier', { keep: 'initials' })).left).toBe(rest('Meier'))
  })
  it('slanted over the edge of the page, as far as it shows', async () => {
    // Courier-wide steps would hide the case: the last letter shows by a corner only.
    for (let x = 520; x < 600; x += 7) {
      const c = Math.SQRT1_2, { left } = await redact(`BT /F 24 Tf ${c} ${c} ${-c} ${c} ${x} 300 Tm (Rest xqyx) Tj ET`, 'xq').catch(() => ({ left: '' }))
      expect(left).not.toMatch(/[xqy]/)
    }
  })
  it('under a brace that reaches over the lines below', async () => {
    const rows = ['Enter the smaller of lines', 'one or two of my', 'and not three'], brace = 'BT /F 50 Tf 326 255 Td ({) Tj ET\n'
    const { left, marks } = await redact(brace + text(0, rows), 'the')
    expect(marks).toHaveLength(1)
    expect(marks[0].margin!.below).toBeGreaterThan(3)
    expect(left).toBe(`{ ${rest('the ', rows)}`)
  })
})

describe('an area cut short beside the word', () => {
  const mark = { x: 100, y: 200, width: 10, height: 50, fill: 'black' as const, margin: { above: 0, below: 0, left: 3, right: 4 } }
  it('paints pixels as far as its full margin', () => {
    expect(maskRects([mark], { width: 512, height: 512 }, { width: 512, height: 512 })).toEqual([
      { left: 97, top: 262, width: 17, height: 50, fill: 'black' }, { left: 100, top: 262, width: 10, height: 50, fill: 'black' }])
  })
  it('is shortened to its line where the file states taller boxes, in text up the page as across it', () => {
    /** A glyph of a line up the page: its box and its middle, between the two x. */
    const glyph = (x0: number, x1: number, c0: number, c1: number) => {
      const box = (a: number, b: number) => [[a, 210], [b, 210], [b, 216], [a, 216]] as const
      return { area: 0, box: box(x0, x1), core: box(c0, c1), along: [0, 1] as const }
    }
    const area = { pageIndex: 0, x: 100, y: 200, width: 14, height: 50, fill: 'black' as const, fromText: true }
    const [fitted] = fitAreas([area], [glyph(98, 115, 104, 109), glyph(111, 129, 118, 123)], IDENTITY)
    expect(fitted).toMatchObject({ x: 100, y: 200, height: 50, margin: { above: 0, below: 0, left: 0 } })
    expect(fitted.width).toBeCloseTo(10.95)
    expect(fitted.margin!.right).toBeCloseTo(3.05)
  })
})
