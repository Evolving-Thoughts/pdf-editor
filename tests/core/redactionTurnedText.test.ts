// A found word goes alone, also where its line runs up the page or slanted, or where a brace over several lines stands on it.
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib'
import { searchDocument } from '../../src/core/search'
import { withMargin, resizeRedaction, type Redaction } from '../../src/core/redactions'
import { glyphCover, markCoverage, pageGlyphs, snapToText, type GlyphBox } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { maskRects } from '../../src/core/pdf/rasterMask'
import { fitAreas } from '../../src/core/redaction/fitAreas'
import { IDENTITY } from '../../src/core/redaction/removeGeometry'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv, openView } from './redactionEnv'

const lines = ['Konto von Meier in Berlin', 'Zweite Zeile daneben hier', 'Dritte Zeile ganz unten']
/** Lines 14 pt apart in 12 pt Helvetica, turned by `angle` degrees counterclockwise, from the middle of the page. */
const text = (angle: number, rows = lines, size = 12, lead = 14) => {
  const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180)
  return `BT /F ${size} Tf ${[c, s, -s, c].map(v => v.toFixed(6)).join(' ')} 300 300 Tm ${rows.map((row, n) => `${n ? `0 ${-lead} Td ` : ''}(${row}) Tj`).join(' ')} ET`
}
async function redact(content: string, word: string, { rotate = 0, keep, before = () => [] }: { rotate?: number; keep?: 'initials'; before?: (pageId: string) => Redaction[] } = {}) {
  const doc = await PDFDocument.create(), page = doc.addPage([600, 600]), font = await doc.embedFont(StandardFonts.Helvetica)
  if (rotate) page.setRotation(degrees(rotate))
  page.node.setFontDictionary(PDFName.of('F'), font.ref)
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
  const view = await openView(bytes), size = await view.size(0), read = await view.text(0), pages = await inspectPages(bytes, 'original'), glyphs = pageGlyphs(read, size)
  await view.destroy()
  const marks = redactionMarks(before(pages[0].id), searchDocument([{ pageIndex: 0, fragments: read }], word).map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs, ...(keep ? { keep } : {}) })), 'black')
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

/** Every letter of the word lies whole under one area as far as it is painted: on a page that becomes an image only that hides it. */
const painted = (marks: readonly Redaction[], word: readonly GlyphBox[], height: number) => word.every(glyph => marks.some(mark => {
  const { x, y, width, height: tall } = mark.margin ? withMargin(mark, mark.margin) : mark
  return x <= glyph.left + .01 && x + width >= glyph.right - .01 && height - y - tall <= glyph.top + .01 && height - y >= glyph.bottom - .01
}))
const lettersOf = (glyphs: readonly GlyphBox[], word: string) => {
  const at = glyphs.map(glyph => glyph.char).join('').indexOf(word)
  return glyphs.slice(at, at + word.length)
}

describe('an area keeps its full margin for pixels', () => {
  it('also where another area already covers the part that is left of it', async () => {
    const [alone] = (await redact(text(45, lines, 24, 29), 'Meier')).marks
    expect(alone.margin).toBeDefined()
    const { marks, glyphs, size } = await redact(text(45, lines, 24, 29), 'Meier', { before: pageId => [{ id: 'drawn', pageId, x: alone.x, y: alone.y, width: alone.width, height: alone.height, fill: 'black' }] })
    expect(painted(marks, lettersOf(glyphs, 'Meier'), size.height)).toBe(true)
  })
  it('also where a slanted word takes several areas', () => {
    const page = { width: 600, height: 600 }
    let several = 0
    for (let degree = -179; degree < 180; degree += 1.5) for (const [size, lead] of [[8, 8.1], [10, 10.9], [6, 6]]) {
      const a = degree * Math.PI / 180, at = (x: number, y: number) => ({ x: 300 + x * Math.cos(a) - y * Math.sin(a), y: 300 + x * Math.sin(a) + y * Math.cos(a) })
      const read = lines.map((text, n) => { const y = n * lead, wide = text.length * size / 2; return { text, breakAfter: true, quad: [at(0, y - size * .9), at(wide, y - size * .9), at(wide, y + size * .2), at(0, y + size * .2)] } })
      const glyphs = pageGlyphs(read, page)
      for (const word of ['daneben', 'Zweite']) {
        const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments: read }], word).map(hit => ({ pageId: 'p', size: page, polygons: hit.polygons, glyphs })), 'black')
        if (marks.length > 1) several++
        expect(painted(marks, lettersOf(glyphs, word), 600), `${word} ${degree}° ${size}/${lead}`).toBe(true)
      }
    }
    expect(several).toBeGreaterThan(10)
  })
  it('when an area in text up the page is pulled along its line', () => {
    const mark: Redaction = { id: 'a', pageId: 'p', x: 100, y: 200, width: 10, height: 50, fill: 'black', origin: 'text', margin: { above: 0, below: 0, left: 3, right: 3 } }
    expect(resizeRedaction(mark, 'ne', 0, 8, { width: 600, height: 600 })).toEqual({ ...mark, height: 58 })
    expect(resizeRedaction(mark, 'ne', 4, 0, { width: 600, height: 600 })).toMatchObject({ adjusted: true, width: 14 })
  })
})

describe('words that do not run across the page', () => {
  it.each([0, 30, 45, 90])('go with their other half on the next line (%d°)', async angle => {
    const rows = ['Der neue Miet-', 'vertrag liegt bei']
    expect((await redact(text(angle, rows), 'Miet')).left).toBe('Der neue liegt bei')
  })
  it.each([4, 30])('count as cut where a frame covers a part of them (%d°)', angle => {
    const a = angle * Math.PI / 180, along = (x: number, y: number) => ({ x: 100 + x * Math.cos(a) - y * Math.sin(a), y: 300 + x * Math.sin(a) + y * Math.cos(a) })
    // Letters set a little apart, so that the frame ends between two of them.
    const glyphs = pageGlyphs([...'Meier'].map((char, n) => ({ text: char, quad: [along(n * 9, 0), along(n * 9 + 7.8, 0), along(n * 9 + 7.8, 12), along(n * 9, 12)] })), { width: 600, height: 600 })
    const inFrame = glyphs.slice(0, 3), left = Math.min(...inFrame.map(g => g.left)) - 1, right = angle === 4 ? glyphs[3].left : Math.max(...inFrame.map(g => g.right))
    expect(new Set(glyphs.map(glyph => glyph.word)).size).toBe(1)
    expect(markCoverage({ id: 'a', pageId: 'p', x: left, y: 200, width: right - left, height: 200, fill: 'black' }, glyphs, 600).cut).not.toBeNull()
    const grown = snapToText({ left, right, top: 200, bottom: 400 }, glyphs)
    for (const glyph of glyphs) expect(glyphCover(grown, glyph)).toBe('full')
  })
  it('are one word upside down, whichever way the angle was rounded', () => {
    const piece = (text: string, x: number, off: number) => ({ text, quad: [{ x, y: 300 }, { x: x - 20, y: 300 + off }, { x: x - 20, y: 288 }, { x, y: 288 }] })
    expect(new Set(pageGlyphs([piece('Mei', 200, 1e-13), piece('er', 180, -1e-13)], { width: 600, height: 600 }).map(glyph => glyph.word)).size).toBe(1)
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
