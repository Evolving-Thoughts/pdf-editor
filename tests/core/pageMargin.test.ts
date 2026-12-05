import { describe, expect, test } from 'vitest'
import { centeredGutter, freeSpot, MARGIN_GAP, pageMargin, placeChips, stackMargin, type Chip, type Rect } from '../../src/core/pageMargin'

const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom })
const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('the column beside the page', () => {
  test('a centred page leaves half the free width on its right', () => {
    expect(centeredGutter(990, 595)).toBe(197.5)
    // Wider than the space: the page scrolls sideways, nothing is beside it.
    expect(centeredGutter(390, 420)).toBe(0)
  })

  test('the column starts a gap right of the page and keeps off the edge of the view', () => {
    // 1440 with the panel: 198 px beside the page.
    expect(pageMargin(595, 198)).toEqual({ kind: 'column', left: 595 + MARGIN_GAP, width: 178 })
    // 1440 without the panel: never wider than a note at 100 %.
    expect(pageMargin(595, 320)).toEqual({ kind: 'column', left: 595 + MARGIN_GAP, width: 200 })
    // 1280 with the panel: 118 px is still room for a short line.
    expect(pageMargin(595, 118)).toEqual({ kind: 'column', left: 595 + MARGIN_GAP, width: 98 })
  })

  test('where the column would be too narrow to read, there is none', () => {
    // 768 with the panel (18 px), phones (11 px).
    expect(pageMargin(458, 18)).toEqual({ kind: 'none' })
    expect(pageMargin(369, 11)).toEqual({ kind: 'none' })
    expect(pageMargin(595, 100)).toEqual({ kind: 'none' })
  })
})

describe('stacking in the column', () => {
  test('entries stand where they want to when they do not touch', () => {
    const tops = stackMargin([{ id: 'a', want: 100, height: 24 }, { id: 'b', want: 300, height: 24 }], { top: 0, bottom: 842 })
    expect(tops).toEqual(new Map([['a', 100], ['b', 300]]))
  })

  test('entries that would overlap are pushed down below each other, in the order of their places', () => {
    const tops = stackMargin([{ id: 'late', want: 110, height: 24 }, { id: 'early', want: 100, height: 24 }, { id: 'third', want: 105, height: 24 }], { top: 0, bottom: 842 }, 4)
    expect(tops.get('early')).toBe(100)
    expect(tops.get('third')).toBe(128)
    expect(tops.get('late')).toBe(156)
  })

  test('at the bottom of the page the stack moves up instead of hanging below it', () => {
    const tops = stackMargin([{ id: 'a', want: 800, height: 24 }, { id: 'b', want: 810, height: 24 }], { top: 0, bottom: 842 }, 4)
    expect(tops.get('b')).toBe(818)
    expect(tops.get('a')).toBe(790)
  })

  test('the top wins when the stack is taller than the page: it starts at the top and runs on below', () => {
    const tops = stackMargin([{ id: 'a', want: 0, height: 30 }, { id: 'b', want: 0, height: 30 }, { id: 'c', want: 0, height: 30 }], { top: 0, bottom: 60 }, 4)
    expect([...tops.values()]).toEqual([0, 34, 68])
  })

  test('nothing in the column ever overlaps', () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({ id: String(i), want: (i * 37) % 200, height: 24 }))
    const tops = stackMargin(entries, { top: 0, bottom: 400 })
    const boxes = entries.map(e => rect(0, tops.get(e.id)!, 10, tops.get(e.id)! + e.height))
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(overlaps(a, b)).toBe(false)
  })
})

describe('a free spot on the paper', () => {
  test('the first candidate inside the page that touches no glyph', () => {
    const text = [rect(70, 100, 500, 112)]
    expect(freeSpot([rect(480, 98, 560, 116), rect(420, 76, 500, 94)], text, rect(0, 0, 595, 842))).toEqual(rect(420, 76, 500, 94))
  })

  test('none when every candidate lies on text or leaves the page', () => {
    expect(freeSpot([rect(560, 10, 620, 28), rect(80, 95, 140, 110)], [rect(70, 100, 500, 112)], rect(0, 0, 595, 842))).toBeNull()
  })
})

describe('state chips in „Text ändern“', () => {
  const page = { width: 369, height: 522 }
  // A page at 62 % on a phone: lines run from the left to the right margin, paragraphs one line apart.
  const lines = [rect(43, 60, 326, 70), rect(43, 72, 326, 82), rect(43, 92, 326, 102), rect(43, 104, 200, 114)]
  const chip = (id: string, block: Rect, line: Rect, width = 150): Chip => ({ id, block, line, width, height: 18 })

  test('with a column every chip goes into it beside its paragraph, stacked when they meet', () => {
    const places = placeChips([chip('a', rect(43, 60, 326, 82), lines[0]), chip('b', rect(43, 72, 326, 82), lines[1])], lines, page, { kind: 'column', left: 381, width: 178 })
    expect(places.get('a')).toEqual({ kind: 'margin', top: 58 })
    expect(places.get('b')).toEqual({ kind: 'margin', top: 80 })
  })

  test('without a column a chip takes free paper right of its first line', () => {
    const short = [rect(43, 60, 150, 70)]
    const places = placeChips([chip('a', rect(43, 60, 150, 70), short[0])], short, page, { kind: 'none' })
    expect(places.get('a')).toEqual({ kind: 'paper', box: rect(158, 58, 308, 76) })
  })

  test('else above its paragraph where no text is, ending where the first line ends', () => {
    const places = placeChips([chip('a', rect(43, 60, 326, 82), lines[0])], lines, page, { kind: 'none' })
    expect(places.get('a')).toEqual({ kind: 'paper', box: rect(176, 40, 326, 58) })
  })

  test('only the mark at the page edge when the paper has no free spot – never on a glyph', () => {
    const dense = Array.from({ length: 40 }, (_, i) => rect(43, 10 + i * 12, 326, 20 + i * 12))
    const places = placeChips([chip('a', rect(43, 214, 326, 236), dense[17])], dense, page, { kind: 'none' })
    const place = places.get('a')!
    expect(place.kind).toBe('mark')
    if (place.kind === 'mark') {
      expect(place.box.top).toBe(214)
      expect(place.box.bottom).toBe(236)
      expect(place.box.left).toBeGreaterThan(326)
      expect(place.box.right).toBeLessThanOrEqual(page.width)
      for (const line of dense) expect(overlaps(place.box, line)).toBe(false)
    }
  })

  test('chips on the paper keep off each other', () => {
    const short = [rect(43, 60, 150, 70), rect(43, 72, 150, 82)]
    const places = placeChips([chip('a', short[0], short[0]), chip('b', short[1], short[1])], short, page, { kind: 'none' })
    const a = places.get('a')!, b = places.get('b')!
    expect(a.kind).toBe('paper')
    expect(b.kind).not.toBe('margin')
    if (a.kind === 'paper' && b.kind === 'paper') expect(overlaps(a.box, b.box)).toBe(false)
  })

  test('a chip without a mark stays away when no spot is free', () => {
    const dense = Array.from({ length: 40 }, (_, i) => rect(0, 10 + i * 12, 369, 20 + i * 12))
    const places = placeChips([{ ...chip('a', rect(0, 214, 369, 236), dense[17]), mark: false }], dense, page, { kind: 'none' })
    expect(places.get('a')).toEqual({ kind: 'none' })
  })
})
