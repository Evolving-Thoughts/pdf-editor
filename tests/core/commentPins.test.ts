import { describe, expect, test } from 'vitest'
import { COMMENT_PIN_SIZE } from '../../src/core/comments'
import { besideComment, clearOfPins, PIN_GAP, pinPixels, pinSpacing, pinSpots, type PinSpot } from '../../src/core/commentPins'
import type { Rect } from '../../src/core/pageMargin'

const page = { width: 600, height: 800 }
const S = COMMENT_PIN_SIZE
/** A pin's box in page points, origin top left, from its comment point (top-left corner, y upwards). */
const pinBox = (point: { x: number; y: number }): Rect => ({ left: point.x, top: page.height - point.y, right: point.x + S, bottom: page.height - point.y + S })
const touches = (a: Rect, b: Rect, gap = 0) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap
const box = (spot: PinSpot, size = S): Rect => ({ left: spot.left, top: spot.top, right: spot.left + size, bottom: spot.top + size })

describe('pins never lie on each other', () => {
  test('a pin on free paper stays where it was set', () => {
    expect(clearOfPins({ x: 100, y: 700 }, [{ x: 300, y: 500 }], page)).toEqual({ x: 100, y: 700 })
  })

  test('a pin set on another moves aside by the pin size, to the nearest free place', () => {
    const other = { x: 100, y: 700 }
    const placed = clearOfPins({ x: 110, y: 695 }, [other], page)
    expect(touches(pinBox(placed), pinBox(other), PIN_GAP)).toBe(false)
    // Right of the other pin, at the height it was set: the smallest way out.
    expect(placed).toEqual({ x: 100 + S + PIN_GAP, y: 695 })
  })

  test('set right on top of another, it goes to its right', () => {
    expect(clearOfPins({ x: 100, y: 700 }, [{ x: 100, y: 700 }], page)).toEqual({ x: 100 + S + PIN_GAP, y: 700 })
  })

  test('between several pins it finds a place that touches none, still on the page', () => {
    const others = [{ x: 100, y: 700 }, { x: 122, y: 700 }, { x: 78, y: 700 }, { x: 100, y: 722 }]
    const placed = clearOfPins({ x: 100, y: 700 }, others, page)
    for (const other of others) expect(touches(pinBox(placed), pinBox(other), PIN_GAP)).toBe(false)
    expect(placed.x).toBeGreaterThanOrEqual(0)
    expect(placed.y).toBeLessThanOrEqual(page.height)
  })

  test('zoomed out or on touch, it keeps apart the pins as seen', () => {
    const other = { x: 100, y: 700 }, seen = { size: 32, spacing: 19 }
    const placed = clearOfPins({ x: 110, y: 695 }, [other], page, seen)
    expect(placed).toEqual({ x: 100 + 32 + 19, y: 695 })
  })

  test('at the page edge it moves along the edge instead of off the page', () => {
    const other = { x: page.width - S, y: 400 }
    const placed = clearOfPins({ x: page.width, y: 400 }, [other], page)
    expect(placed.x).toBeLessThanOrEqual(page.width - S)
    expect(touches(pinBox(placed), pinBox(other), PIN_GAP)).toBe(false)
  })
})

describe('„Neuer Kommentar daneben“', () => {
  test('sets the new pin right below the comment, with a gap', () => {
    const comment = { x: 100, y: 700 }
    const beside = besideComment(comment, [comment], page)
    expect(beside.x).toBeGreaterThan(comment.x + S)
    expect(beside.y).toBeLessThan(comment.y - S)
    expect(touches(pinBox(beside), pinBox(comment), PIN_GAP)).toBe(false)
  })

  test('touches no other pin either', () => {
    const comment = { x: 100, y: 700 }
    const first = besideComment(comment, [comment], page)
    const second = besideComment(comment, [comment, first], page)
    for (const other of [comment, first]) expect(touches(pinBox(second), pinBox(other), PIN_GAP)).toBe(false)
  })

  test('zoomed out on touch, the pins as seen keep apart as well', () => {
    const comment = { x: 100, y: 700 }, seen = { size: 32, spacing: 19 }
    const beside = besideComment(comment, [comment], page, seen)
    expect(beside.x - comment.x).toBeGreaterThanOrEqual(seen.size + seen.spacing)
    expect(comment.y - beside.y).toBeGreaterThanOrEqual(seen.size + seen.spacing)
  })

  test('in the bottom right corner it still lands on the page, clear of the comment', () => {
    const comment = { x: page.width - S, y: S }
    const beside = besideComment(comment, [comment], page)
    expect(beside.x).toBeLessThanOrEqual(page.width - S)
    expect(beside.y).toBeGreaterThanOrEqual(S)
    expect(touches(pinBox(beside), pinBox(comment), PIN_GAP)).toBe(false)
  })
})

describe('pins beside the words they point at', () => {
  // One line of text from 70 to 400, 11 pt high: „Die Grundmiete beträgt 850 Euro …“, words 4 pt apart.
  const line = (top: number, from = 70, to = 400, step = 40): Rect[] => {
    const words: Rect[] = []
    for (let left = from; left + 36 <= to; left += step) words.push({ left, top, right: left + 36, bottom: top + 11 })
    return words
  }

  test('a pin on free paper stays at its point', () => {
    const spots = pinSpots([{ id: 'a', left: 450, top: 100 }], line(100), page, S)
    expect(spots.get('a')).toEqual({ kind: 'anchor', left: 450, top: 100 })
  })

  test('a pin on a word moves to the edge of the word and keeps off every word', () => {
    const words = line(100)
    // Set on the second word of the line.
    const spot = pinSpots([{ id: 'a', left: 115, top: 102 }], words, page, S).get('a')!
    expect(spot.kind).toBe('beside-text')
    for (const word of words) expect(touches(box(spot), word)).toBe(false)
    // Right at the word: less than a pin away from its point.
    expect(Math.hypot(spot.left - 115, spot.top - 102)).toBeLessThanOrEqual(S)
  })

  test('in a paragraph the free place is often before or after the line', () => {
    const words = [...line(100), ...line(116), ...line(132)]
    const spot = pinSpots([{ id: 'a', left: 75, top: 118 }], words, page, S).get('a')!
    for (const word of words) expect(touches(box(spot), word)).toBe(false)
    expect(spot.left + S).toBeLessThanOrEqual(70)
    // At the height of its line.
    expect(spot.top).toBeLessThan(121.5)
    expect(spot.top + S).toBeGreaterThan(121.5)
    // Its middle just under the line: the line to its note runs under the words, not through them.
    expect(spot.top + S / 2).toBeGreaterThan(127)
    expect(spot.top + S / 2).toBeLessThan(132)
  })

  test('in a paragraph it can stand above it, beside the line, but never on another line', () => {
    const words = [...line(100), ...line(116), ...line(132)]
    const spot = pinSpots([{ id: 'a', left: 380, top: 118 }], words, page, S).get('a')!
    for (const word of words) expect(touches(box(spot), word)).toBe(false)
  })

  test('where nothing near is free, the pin stays at its point', () => {
    // Text over the whole page.
    const words: Rect[] = []
    for (let top = 0; top < page.height; top += 12) words.push(...line(top, 0, 600, 40))
    expect(pinSpots([{ id: 'a', left: 300, top: 400 }], words, page, S).get('a')).toEqual({ kind: 'anchor', left: 300, top: 400 })
  })

  test('a moved pin keeps off the other pins, and pins never lie on each other', () => {
    const words = line(100)
    const pins = [{ id: 'a', left: 40, top: 98 }, { id: 'b', left: 115, top: 102 }, { id: 'c', left: 118, top: 104 }]
    const spots = pinSpots(pins, words, page, S)
    const boxes = pins.map(pin => box(spots.get(pin.id)!))
    boxes.forEach((a, i) => boxes.forEach((b, j) => { if (i < j) expect(touches(a, b), `${pins[i].id} and ${pins[j].id}`).toBe(false) }))
    for (const pin of pins.slice(1)) for (const word of words) expect(touches(box(spots.get(pin.id)!), word)).toBe(false)
  })

  test('pins stored on each other (older drafts) are drawn apart', () => {
    const spots = pinSpots([{ id: 'a', left: 450, top: 300 }, { id: 'b', left: 455, top: 305 }], [], page, S)
    expect(spots.get('a')).toEqual({ kind: 'anchor', left: 450, top: 300 })
    expect(spots.get('b')!.kind).toBe('apart')
    expect(touches(box(spots.get('a')!), box(spots.get('b')!), PIN_GAP)).toBe(false)
  })

  test('the size is the pin as seen: zoomed out, a pin needs more page room', () => {
    expect(pinPixels(1, false)).toBe(S)
    expect(pinPixels(0.5, false)).toBe(16)
    expect(pinPixels(0.5, true)).toBe(20)
    const big = 16 / 0.5
    const spots = pinSpots([{ id: 'a', left: 450, top: 300 }, { id: 'b', left: 450 + S + 4, top: 300 }], [], page, big)
    expect(touches(box(spots.get('a')!, big), box(spots.get('b')!, big))).toBe(false)
  })

  test('on touch, drawn pins stand so far apart that a tap on one never lands in the target of the next', () => {
    // A 20 px pin with a 44 px target reaches 12 px past each edge; at 50 % that is 24 page points.
    expect(pinSpacing(1, false)).toBe(PIN_GAP)
    expect(pinSpacing(0.5, true)).toBe(24)
    const size = pinPixels(0.5, true) / 0.5, spacing = pinSpacing(0.5, true)
    const spots = pinSpots([{ id: 'a', left: 300, top: 300 }, { id: 'b', left: 300 + size + 4, top: 300 }], [], page, size, spacing)
    expect(touches(box(spots.get('a')!, size), box(spots.get('b')!, size), spacing)).toBe(false)
  })
})

describe('T27.2: pins in dense paragraphs cover no word', () => {
  const A4 = { width: 595, height: 842 }
  /** A paragraph of long lines from 70 to 525 (words 36 wide, 4 apart), `pitch` from line to line, words `height` high. */
  const paragraph = (pitch: number, height: number, lines = 8, top = 300): Rect[] => {
    const words: Rect[] = []
    for (let n = 0; n < lines; n++) for (let left = 70; left + 36 <= 525; left += 40) words.push({ left, top: top + n * pitch, right: left + 36, bottom: top + n * pitch + height })
    return words
  }
  const onPage = (spot: PinSpot, size: number) => spot.left >= 0 && spot.top >= 0 && spot.left + size <= A4.width && spot.top + size <= A4.height
  const cases = [
    { pitch: 12, height: 9 }, { pitch: 16, height: 11 }, { pitch: 24, height: 16 },
  ]
  for (const { pitch, height } of cases) {
    for (const [label, size, spacing] of [['at 100 %', S, PIN_GAP], ['on touch at 62 %', pinPixels(0.62, true) / 0.62, pinSpacing(0.62, true)]] as const) {
      test(`${pitch}-pt lines, ${label}: a pin set mid-line in the middle of the paragraph moves off every word`, () => {
        const words = paragraph(pitch, height)
        const anchor = { id: 'a', left: 300, top: 300 + 3 * pitch + 2 }
        const spot = pinSpots([anchor], words, A4, size, spacing).get('a')!
        expect(spot.kind).toBe('beside-text')
        expect(onPage(spot, size)).toBe(true)
        for (const word of words) expect(touches(box(spot, size), word), JSON.stringify({ spot, word })).toBe(false)
      })

      test(`${pitch}-pt lines, ${label}: three pins on neighbouring lines all keep off the words and off each other`, () => {
        const words = paragraph(pitch, height)
        const pins = [0, 1, 2].map(n => ({ id: `p${n}`, left: 200 + n * 60, top: 300 + (2 + n) * pitch + 2 }))
        const spots = pinSpots(pins, words, A4, size, spacing)
        const boxes = pins.map(pin => box(spots.get(pin.id)!, size))
        for (const [index, pinRect] of boxes.entries()) {
          expect(onPage(spots.get(pins[index].id)!, size)).toBe(true)
          for (const word of words) expect(touches(pinRect, word), `${pins[index].id} on ${JSON.stringify(word)}`).toBe(false)
        }
        boxes.forEach((a, i) => boxes.forEach((b, j) => { if (i < j) expect(touches(a, b, spacing - 0.01), `p${i} and p${j}`).toBe(false) }))
      })
    }
  }

  test('where the lines leave room between them, the pin moves between the lines near its word', () => {
    const words = paragraph(44, 11)
    const spot = pinSpots([{ id: 'a', left: 300, top: 300 + 44 * 3 + 2 }], words, A4, S).get('a')!
    for (const word of words) expect(touches(box(spot), word)).toBe(false)
    expect(Math.abs(spot.left - 300)).toBeLessThanOrEqual(S)
  })

  test('beside the line the pin takes the nearer edge of the paragraph', () => {
    const words = paragraph(16, 11)
    const nearRight = pinSpots([{ id: 'a', left: 480, top: 300 + 16 * 3 + 2 }], words, A4, S).get('a')!
    // The last word of the line ends at 506.
    expect(nearRight.left).toBeGreaterThanOrEqual(506)
    const nearLeft = pinSpots([{ id: 'a', left: 110, top: 300 + 16 * 3 + 2 }], words, A4, S).get('a')!
    expect(nearLeft.left + S).toBeLessThanOrEqual(70)
  })
})
