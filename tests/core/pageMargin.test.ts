import { describe, expect, test } from 'vitest'
import { besideText, centeredGutter, freeSpot, MARGIN_GAP, pageMargin, placeChips, stackMargin, stateColumn, type Chip, type Rect } from '../../src/core/pageMargin'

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

describe('the column of the states in „Text ändern“ (T26.13b)', () => {
  test('right of the page wherever it fits there, as the notes', () => {
    expect(stateColumn(595, 198, 198)).toEqual({ kind: 'column', side: 'right', left: 595 + MARGIN_GAP, width: 178 })
    expect(stateColumn(595, 118, 400)).toEqual({ kind: 'column', side: 'right', left: 595 + MARGIN_GAP, width: 98 })
  })

  test('left of the page where the page moved right and left its room there; it ends a gap before the page', () => {
    expect(stateColumn(595, 22, 238, 280)).toEqual({ kind: 'column', side: 'left', left: -MARGIN_GAP - 218, width: 218 })
    expect(stateColumn(595, 22, 238)).toEqual({ kind: 'column', side: 'left', left: -MARGIN_GAP - 200, width: 200 })
  })

  test('none where neither side has room to read', () => {
    expect(stateColumn(523, 18, 21)).toEqual({ kind: 'none' })
    expect(stateColumn(369, 11, 11)).toEqual({ kind: 'none' })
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

describe('the label of a pending redaction (T26.8)', () => {
  const page = { width: 595, height: 842 }
  const lines = [rect(70, 100, 500, 112), rect(70, 116, 500, 128), rect(70, 132, 300, 144)]
  const label = (id: string, line: Rect, width = 150): Chip => ({ id, block: line, line, width, height: 20 })

  test('in the column it keeps clear of the notes standing there', () => {
    const places = placeChips([label('cut', lines[0])], lines, page, { kind: 'column', left: 607, width: 178 }, [{ top: 90, bottom: 114 }])
    expect(places.get('cut')).toEqual({ kind: 'margin', top: 118 })
  })

  test('labels pushed down past several notes stay off every one of them', () => {
    const notes = [{ top: 90, bottom: 114 }, { top: 118, bottom: 142 }]
    const places = placeChips([label('a', lines[0]), label('b', lines[1])], lines, page, { kind: 'column', left: 607, width: 178 }, notes)
    const a = places.get('a')!, b = places.get('b')!
    expect(a).toEqual({ kind: 'margin', top: 146 })
    expect(b).toEqual({ kind: 'margin', top: 170 })
  })

  test('a label the notes push off the page goes to the paper instead', () => {
    const places = placeChips([label('cut', rect(70, 800, 300, 812))], [rect(70, 800, 300, 812)], page, { kind: 'column', left: 607, width: 178 }, [{ top: 790, bottom: 842 }])
    expect(places.get('cut')).toEqual({ kind: 'paper', box: rect(308, 798, 458, 818) })
  })

  test('without notes the column works as before', () => {
    const places = placeChips([label('cut', lines[1])], lines, page, { kind: 'column', left: 607, width: 178 }, [])
    expect(places.get('cut')).toEqual({ kind: 'margin', top: 114 })
  })
})

describe('a floating label beside the text (T26.8)', () => {
  const page = { width: 458, height: 648 }
  const size = { width: 120, height: 20 }
  const free = (spot: Rect | null, text: readonly Rect[], anchor: Rect) => {
    expect(spot).not.toBeNull()
    for (const box of text) expect(overlaps(spot!, box)).toBe(false)
    expect(overlaps(spot!, anchor)).toBe(false)
    expect(spot!.left).toBeGreaterThanOrEqual(0)
    expect(spot!.top).toBeGreaterThanOrEqual(0)
    expect(spot!.right).toBeLessThanOrEqual(page.width)
    expect(spot!.bottom).toBeLessThanOrEqual(page.height)
  }

  test('right of its anchor where the paper is free', () => {
    const pin = rect(100, 300, 116, 316)
    expect(besideText(pin, size, [], page)).toEqual(rect(120, 300, 240, 320))
  })

  test('left of its anchor where the right is taken by text', () => {
    const pin = rect(300, 300, 316, 316), text = [rect(318, 298, 450, 312)]
    const spot = besideText(pin, size, text, page)
    free(spot, text, pin)
    expect(spot).toEqual(rect(176, 300, 296, 320))
  })

  test('beside the end of the lines, not over them, when the anchor sits in a paragraph', () => {
    // A pin under the first line of a paragraph at 768 with the panel: lines from 58 to 300, 12 px apart.
    const text = Array.from({ length: 4 }, (_, i) => rect(58, 250 + i * 12, 300, 259 + i * 12))
    const pin = rect(180, 259, 196, 275)
    const spot = besideText(pin, size, text, page)
    free(spot, text, pin)
    expect(spot!.left).toBeGreaterThanOrEqual(300)
  })

  test('under the paragraph when the lines run across the whole page', () => {
    const text = Array.from({ length: 4 }, (_, i) => rect(4, 250 + i * 12, 454, 259 + i * 12))
    const pin = rect(180, 259, 196, 275)
    const spot = besideText(pin, size, text, page)
    free(spot, text, pin)
    expect(spot!.bottom <= 250 || spot!.top >= 295).toBe(true)
  })

  test('not farther away than it may go', () => {
    const text = Array.from({ length: 10 }, (_, i) => rect(4, 250 + i * 12, 454, 259 + i * 12))
    expect(besideText(text[4], size, text, page, 20)).toBeNull()
    expect(besideText(text[4], size, text, page)).not.toBeNull()
  })

  test('none when the page is full of text', () => {
    const text = Array.from({ length: 60 }, (_, i) => rect(0, i * 11, 458, i * 11 + 10))
    expect(besideText(rect(180, 300, 196, 316), size, text, page)).toBeNull()
  })

  test('never on a glyph, wherever the anchor is', () => {
    const text = Array.from({ length: 30 }, (_, i) => rect(40 + (i % 3) * 20, 20 + i * 20, 300 + (i % 5) * 30, 30 + i * 20))
    for (let y = 0; y < 600; y += 37) for (let x = 0; x < 440; x += 53) {
      const anchor = rect(x, y, x + 16, y + 16), spot = besideText(anchor, size, text, page)
      if (spot) free(spot, text, anchor)
    }
  })
})
