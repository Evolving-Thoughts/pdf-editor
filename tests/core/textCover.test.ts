import { describe, expect, it } from 'vitest'
import { coverLines, glyphCover, markCover, pageGlyphs, snapMark, snapToText, textCoverage, type GlyphBox } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { redactionCheck, redactionCheckLines } from '../../src/core/redactionImpact'
import type { Redaction } from '../../src/core/redactions'
import type { DocumentPage } from '../../src/core/pages'
import type { SearchFragment } from '../../src/core/search'

const size = { width: 600, height: 800 }
/** One line of evenly wide glyphs in displayed page points (top-left origin), like PDF.js delivers a text item. */
function line(text: string, left: number, top: number, glyphWidth = 10, height = 20): GlyphBox[] {
  return [...text].flatMap((char, i) => char === ' ' ? [] : [{ left: left + i * glyphWidth, top, right: left + (i + 1) * glyphWidth, bottom: top + height }])
}
/** The critique's case: an IBAN line, 20 points high, from y = 200 to 220. */
const iban = line('DE12 5001 0517 0648 4898 90', 100, 200)
const area = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

describe('which glyphs an area covers', () => {
  it('recognizes a line hit only in its lower half as cut, not as covered', () => {
    const lowerHalf = area(90, 210, 400, 230)
    const coverage = textCoverage(lowerHalf, iban)
    expect(coverage.cover).toBe('partial')
    expect(coverage.full).toBe(0)
    expect(coverage.partial).toBeGreaterThan(10)
  })

  it('counts a line covered from top to bottom as fully covered', () => {
    const coverage = textCoverage(area(95, 198, 400, 222), iban)
    expect(coverage.cover).toBe('full')
    expect(coverage.partial).toBe(0)
    expect(coverage.full).toBe(iban.length)
  })

  it('finds no text in an empty part of the page', () => {
    expect(textCoverage(area(100, 400, 300, 500), iban)).toEqual({ cover: 'none', full: 0, partial: 0 })
  })

  it('cuts one glyph when the area ends in the middle of it, even with the line fully covered in height', () => {
    // From the left of the line to x = 125: „D“ and „E“ whole, „1“ (120–130) cut.
    expect(textCoverage(area(95, 195, 125, 225), iban)).toEqual({ cover: 'partial', full: 2, partial: 1 })
  })

  it('does not count an area that only shares an edge with a glyph, nor a hair of estimation noise', () => {
    const glyph = iban[0]
    expect(glyphCover(area(0, 200, 100, 220), glyph)).toBe('none')
    expect(glyphCover(area(0, 200, 100.1, 220), glyph)).toBe('none')
    expect(glyphCover(area(99.9, 199.9, 110.1, 220.1), glyph)).toBe('full')
  })
})

describe('snapping an area to the text it touches', () => {
  it('grows a half-hit line to the full glyph height and to whole glyphs at both ends', () => {
    // Starts inside „D“ (100–110) and ends inside the „5“ of 5001 (150–160), lower half only.
    const snapped = snapToText(area(104, 212, 155, 228), iban)
    expect(snapped).toEqual(area(100, 200, 160, 228))
    expect(textCoverage(snapped, iban).cover).toBe('full')
  })

  it('covers every line it touches in full height, also two lines hit at their edges', () => {
    const second = line('Kontoinhaber Max Muster', 100, 226)
    const glyphs = [...iban, ...second]
    // From the lower part of the IBAN into the upper part of the next line.
    const snapped = snapToText(area(100, 215, 200, 232), glyphs)
    expect(snapped.top).toBe(200)
    expect(snapped.bottom).toBe(246)
    expect(textCoverage(snapped, glyphs).partial).toBe(0)
  })

  it('leaves an area without text exactly as drawn', () => {
    const drawn = area(100, 400, 300, 500)
    expect(snapToText(drawn, iban)).toEqual(drawn)
  })

  it('works on pending marks, whose origin is at the bottom of the page', () => {
    // The lower half of the IBAN, 210–220 from the top, is y = 580–590 from the bottom.
    const mark: Redaction = { id: 'm', pageId: 'p', x: 100, y: 580, width: 300, height: 10, fill: 'black' }
    expect(markCover(mark, iban, size.height)).toBe('partial')
    const snapped = snapMark(mark, iban, size)
    expect(snapped).toMatchObject({ id: 'm', pageId: 'p', fill: 'black', x: 100, y: 580, height: 20 })
    expect(markCover(snapped, iban, size.height)).toBe('full')
  })

  it('stays on the page', () => {
    const atEdge = [{ left: 590, top: 0, right: 600, bottom: 20 }]
    const mark: Redaction = { id: 'm', pageId: 'p', x: 580, y: 785, width: 15, height: 10, fill: 'black' }
    const snapped = snapMark(mark, atEdge, size)
    expect(snapped.x + snapped.width).toBeLessThanOrEqual(600)
    expect(snapped.y + snapped.height).toBeLessThanOrEqual(800)
  })

  it('covers only the cut marks in full lines, as one new list, and leaves the others as they are', () => {
    const cut: Redaction = { id: 'cut', pageId: 'p', x: 100, y: 580, width: 300, height: 10, fill: 'black' }
    const free: Redaction = { id: 'free', pageId: 'p', x: 100, y: 100, width: 50, height: 50, fill: 'white' }
    const other: Redaction = { id: 'other', pageId: 'q', x: 100, y: 580, width: 300, height: 10, fill: 'black' }
    const next = coverLines([cut, free, other], new Map([['p', { glyphs: iban, size }]]))
    expect(next.map(mark => mark.id)).toEqual(['cut', 'free', 'other'])
    expect(markCover(next[0], iban, size.height)).toBe('full')
    expect(next[1]).toEqual(free)
    expect(next[2]).toEqual(other)
  })
})

describe('glyph boxes from the page text', () => {
  it('splits a text item into one box per drawn character, using the measured advances, and skips spaces', () => {
    const fragment: SearchFragment = { text: 'AB C', quad: [{ x: 100, y: 200 }, { x: 140, y: 200 }, { x: 140, y: 220 }, { x: 100, y: 220 }], advances: [0, .25, .5, .75, 1] }
    expect(pageGlyphs([fragment], size)).toEqual([area(100, 200, 110, 220), area(110, 200, 120, 220), area(130, 200, 140, 220)])
  })

  it('clips glyphs to the page, so an area on the page can cover them', () => {
    const fragment: SearchFragment = { text: 'X', quad: [{ x: 595, y: 10 }, { x: 605, y: 10 }, { x: 605, y: 30 }, { x: 595, y: 30 }] }
    expect(pageGlyphs([fragment], size)).toEqual([area(595, 10, 600, 30)])
  })
})

describe('search hits cover whole glyphs only', () => {
  it('grows a hit whose margin reaches into a neighbouring glyph so that the glyph is covered whole', () => {
    // „5001“ is found; its margin reaches into the space and the glyphs beside it.
    const hit = [{ x: 140, y: 200 }, { x: 180, y: 200 }, { x: 180, y: 220 }, { x: 140, y: 220 }]
    const tight = line('DE125001', 100, 200)
    const [mark] = redactionMarks([], [{ pageId: 'p', size, polygons: [hit], glyphs: tight }], 'black')
    expect(markCover(mark, tight, size.height)).toBe('full')
    expect(textCoverage({ left: mark.x, right: mark.x + mark.width, top: size.height - mark.y - mark.height, bottom: size.height - mark.y }, tight).partial).toBe(0)
  })
})

describe('the export check after redacting', () => {
  const sheet = (id: string, extra: Partial<DocumentPage> = {}): DocumentPage =>
    ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0, ...extra })

  it('is absent without redacted pages', () => {
    expect(redactionCheck([sheet('a')])).toBeNull()
  })

  it('names the pages whose areas cut text when they were applied, and those it cannot tell', () => {
    expect(redactionCheck([sheet('a', { redacted: true, cut: 0 }), sheet('b'), sheet('c', { redacted: true, cut: 2 }), sheet('d', { redacted: true })]))
      .toEqual({ pages: 3, cut: [{ pageIndex: 2, areas: 2 }], unknown: [3] })
  })

  it('says what was checked and what not, and never that there are no problems', () => {
    const none = redactionCheckLines({ pages: 1, cut: [], unknown: [] })
    expect(none.cut).toBeNull()
    expect(none.checked).toBe('Geprüft: Kein Schwärzungsbereich hat erkannten Text angeschnitten. Nicht prüfen lässt sich Text in Bildern und eingescannten Seiten. Sieh dir die geschwärzten Seiten im Export an.')
    expect(redactionCheckLines({ pages: 1, cut: [{ pageIndex: 0, areas: 1 }], unknown: [] }).cut).toBe('1 Bereich auf Seite 1 hat beim Schwärzen Text angeschnitten.')
    expect(redactionCheckLines({ pages: 1, cut: [{ pageIndex: 1, areas: 2 }], unknown: [] }).cut).toBe('2 Bereiche auf Seite 2 haben beim Schwärzen Text angeschnitten.')
    const many = redactionCheckLines({ pages: 3, cut: [{ pageIndex: 0, areas: 1 }, { pageIndex: 2, areas: 1 }], unknown: [4] })
    expect(many.cut).toBe('2 Bereiche auf Seite 1 und 3 haben beim Schwärzen Text angeschnitten.')
    expect(many.checked).toBe('Für Seite 5 ist nicht bekannt, ob ein Bereich Text angeschnitten hat. Nicht prüfen lässt sich Text in Bildern und eingescannten Seiten. Sieh dir die geschwärzten Seiten im Export an.')
    expect(redactionCheckLines({ pages: 2, cut: [], unknown: [0, 1] }).checked).toMatch(/^Für Seite 1 und 2 ist nicht bekannt/)
    for (const lines of [none, many]) expect(JSON.stringify(lines)).not.toMatch(/keine Probleme/)
  })
})
