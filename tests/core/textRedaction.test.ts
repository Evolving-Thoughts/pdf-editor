import { describe, expect, it } from 'vitest'
import { redactionMarks, selectionPolygons, type RedactionTarget } from '../../src/core/textRedaction'
import { searchDocument, type SearchFragment } from '../../src/core/search'
import type { Redaction } from '../../src/core/redactions'

const size = { width: 600, height: 800 }
/** A horizontal text quad in displayed page points, top-left origin (like PDF.js viewport points). */
const quad = (x: number, top: number, width: number, height: number) => [
  { x, y: top }, { x: x + width, y: top }, { x: x + width, y: top + height }, { x, y: top + height },
]
const target = (polygons: RedactionTarget['polygons'], pageId = 'p', pageSize = size): RedactionTarget => ({ pageId, size: pageSize, polygons })

describe('text redaction marks', () => {
  it('turns a found word into one pending area in page points with the origin at the bottom, slightly larger than the text', () => {
    const [mark] = redactionMarks([], [target([quad(100, 200, 80, 20)])], 'black')
    expect(mark.pageId).toBe('p')
    expect(mark.fill).toBe('black')
    // Covers the whole quad: x 100–180, y (from the bottom) 580–600.
    expect(mark.x).toBeLessThan(100)
    expect(mark.x + mark.width).toBeGreaterThan(180)
    expect(mark.y).toBeLessThan(580)
    expect(mark.y + mark.height).toBeGreaterThan(600)
    // … but only by a small margin.
    expect(mark.width).toBeLessThan(80 + 20)
    expect(mark.height).toBeLessThan(20 + 10)
  })

  it('covers text running down a rotated page (90°): the area follows the vertical quad', () => {
    // On a page rotated by 90° a line runs top to bottom: 20 wide, 120 long.
    const vertical = [{ x: 300, y: 100 }, { x: 300, y: 220 }, { x: 280, y: 220 }, { x: 280, y: 100 }]
    const [mark] = redactionMarks([], [target([vertical], 'r', { width: 800, height: 600 })], 'black')
    expect(mark.x).toBeLessThan(280)
    expect(mark.x + mark.width).toBeGreaterThan(300)
    expect(mark.y).toBeLessThan(600 - 220)
    expect(mark.y + mark.height).toBeGreaterThan(600 - 100)
    expect(mark.width).toBeLessThan(30)
  })

  it('covers a slanted quad completely by its bounding box', () => {
    const slanted = [{ x: 100, y: 100 }, { x: 170, y: 30 }, { x: 184, y: 44 }, { x: 114, y: 114 }]
    const [mark] = redactionMarks([], [target([slanted])], 'white')
    expect(mark.x).toBeLessThanOrEqual(100)
    expect(mark.x + mark.width).toBeGreaterThanOrEqual(184)
    expect(mark.y).toBeLessThanOrEqual(800 - 114)
    expect(mark.y + mark.height).toBeGreaterThanOrEqual(800 - 30)
    expect(mark.fill).toBe('white')
  })

  it('keeps every area on the page, so it passes the redaction checks', () => {
    const marks = redactionMarks([], [target([quad(-10, -5, 60, 20), quad(570, 790, 60, 20)])], 'black')
    expect(marks).toHaveLength(2)
    for (const mark of marks) {
      expect(mark.x).toBeGreaterThanOrEqual(0)
      expect(mark.y).toBeGreaterThanOrEqual(0)
      expect(mark.x + mark.width).toBeLessThanOrEqual(600)
      expect(mark.y + mark.height).toBeLessThanOrEqual(800)
      expect(mark.width).toBeGreaterThanOrEqual(2)
      expect(mark.height).toBeGreaterThanOrEqual(2)
    }
  })

  it('never covers the unmarked part of a partly selected first or last line, however many full lines lie between', () => {
    // Lines 100–500 wide, 12 high, 14 apart: the padded boxes of neighbouring lines touch.
    const selection = (lines: number, firstFrom: number, lastTo: number) => Array.from({ length: lines }, (_, i) => {
      const left = i === 0 ? firstFrom : 100, right = i === lines - 1 ? lastTo : 500
      return quad(left, 100 + i * 14, right - left, 12)
    })
    for (const [lines, firstFrom, lastTo] of [[4, 200, 400], [6, 300, 300], [8, 300, 300]]) {
      const marks = redactionMarks([], [target(selection(lines, firstFrom, lastTo))], 'black')
      const top = (mark: Redaction) => 800 - mark.y - mark.height, bottom = (mark: Redaction) => 800 - mark.y
      const over = (mark: Redaction, lineTop: number, from: number, to: number) =>
        top(mark) < lineTop + 12 - 1 && bottom(mark) > lineTop + 1 && mark.x < to - 3 && mark.x + mark.width > from + 3
      const lastTop = 100 + (lines - 1) * 14
      expect(marks.filter(mark => over(mark, 100, 100, firstFrom))).toEqual([])
      expect(marks.filter(mark => over(mark, lastTop, lastTo, 500))).toEqual([])
      // Every selected line is still covered.
      for (let i = 0; i < lines; i++) expect(marks.some(mark => top(mark) <= 100 + i * 14 && bottom(mark) >= 112 + i * 14)).toBe(true)
    }
  })

  it('snaps a partly selected line to the words it cuts, not to the whole line', () => {
    // Words 40 wide, 10 apart, from x 100 on; the selection starts and ends inside a word.
    let word = 0
    const glyphs = [0, 1, 2, 3].flatMap(line => Array.from({ length: 8 }, (_, i) => ({ left: 100 + i * 50, right: 140 + i * 50, top: 100 + line * 14, bottom: 112 + line * 14, word: word++ })))
    const polygons = [quad(270, 100, 230, 12), quad(100, 114, 400, 12), quad(100, 128, 400, 12), quad(100, 142, 220, 12)]
    const marks = redactionMarks([], [{ ...target(polygons), glyphs }], 'black')
    const first = marks.filter(mark => 800 - mark.y - mark.height < 105)
    const last = marks.filter(mark => 800 - mark.y > 150)
    // „Word“ at 250–290 is cut at the start and grows in full; 200–240 stays uncovered.
    expect(Math.min(...first.map(mark => mark.x))).toBeGreaterThan(240)
    expect(Math.min(...first.map(mark => mark.x))).toBeLessThanOrEqual(250)
    // The word at 300–340 is cut at the end and grows; 350–390 stays uncovered.
    expect(Math.max(...last.map(mark => mark.x + mark.width))).toBeGreaterThanOrEqual(340)
    expect(Math.max(...last.map(mark => mark.x + mark.width))).toBeLessThan(350)
  })

  it('drops text that lies entirely off the page', () => {
    expect(redactionMarks([], [target([quad(700, 100, 40, 12)])], 'black')).toEqual([])
  })

  it('joins pieces of one line into one area, but not the end of one line with the start of the next', () => {
    const pieces = redactionMarks([], [target([quad(100, 200, 40, 20), quad(140, 200, 40, 20)])], 'black')
    expect(pieces).toHaveLength(1)
    expect(pieces[0].x).toBeLessThan(100)
    expect(pieces[0].x + pieces[0].width).toBeGreaterThan(180)
    const lines = redactionMarks([], [target([quad(400, 200, 100, 20), quad(50, 224, 100, 20)])], 'black')
    expect(lines).toHaveLength(2)
  })

  it('joins the single characters a cropped line is split into', () => {
    const chars = Array.from({ length: 6 }, (_, i) => quad(100 + i * 10, 300, 10, 14))
    expect(redactionMarks([], [target(chars)], 'black')).toHaveLength(1)
  })

  it('does not mark again what an existing area on the same page already covers', () => {
    const existing: Redaction = { id: 'old', pageId: 'p', x: 50, y: 550, width: 200, height: 80, fill: 'black' }
    expect(redactionMarks([existing], [target([quad(100, 200, 80, 20)])], 'black')).toEqual([])
    expect(redactionMarks([existing], [target([quad(100, 200, 80, 20)], 'other')], 'black')).toHaveLength(1)
    // Two hits at the same place count once.
    expect(redactionMarks([], [target([quad(100, 200, 80, 20)]), target([quad(100, 200, 80, 20)])], 'black')).toHaveLength(1)
  })

  it('gives every new area its own id', () => {
    const marks = redactionMarks([], [target([quad(10, 10, 40, 12)]), target([quad(10, 100, 40, 12)])], 'black')
    expect(new Set(marks.map(mark => mark.id)).size).toBe(2)
  })
})

describe('selected text as polygons', () => {
  const fragments: SearchFragment[] = [
    { text: 'Name: Erika', quad: quad(100, 100, 110, 20) },
    { text: 'Mustermann', quad: quad(100, 130, 100, 20), advances: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] },
  ]

  it('takes the selected characters of each text piece, using measured advances where known', () => {
    const polygons = selectionPolygons(fragments, [{ fragment: 0, from: 6, to: 11 }, { fragment: 1, from: 0, to: 4 }])
    expect(polygons).toHaveLength(2)
    expect(polygons[0][0].x).toBeCloseTo(160)
    expect(polygons[0][1].x).toBeCloseTo(210)
    expect(polygons[1][0].x).toBeCloseTo(100)
    expect(polygons[1][1].x).toBeCloseTo(140)
  })

  it('ignores empty or unknown parts', () => {
    expect(selectionPolygons(fragments, [{ fragment: 0, from: 3, to: 3 }, { fragment: 5, from: 0, to: 2 }, { fragment: 1, from: 4, to: 99 }])).toHaveLength(1)
  })
})

describe('search hits in textboxes', () => {
  it('says which hits lie in textboxes, so they can be left out honestly', () => {
    const word = (text: string): SearchFragment => ({ text, quad: quad(0, 0, text.length * 10, 10) })
    const hits = searchDocument([
      { pageIndex: 0, fragments: [word('Geheim')] },
      { pageIndex: 0, fragments: [word('geheim')], textbox: true },
    ], 'geheim')
    expect(hits.map(hit => !!hit.textbox)).toEqual([false, true])
  })
})
