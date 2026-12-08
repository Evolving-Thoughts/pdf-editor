import { describe, expect, test } from 'vitest'
import { handlePlaces, spotOnPage, touchReach } from '../../src/core/touchTargets'
import type { Rect } from '../../src/core/pageMargin'

const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom })
const band = (line: Rect, reach: { up: number; down: number }) => ({ top: line.top - reach.up, bottom: line.bottom + reach.down })
const target = (line: Rect, r: { up: number; down: number; left: number; right: number }) =>
  ({ left: line.left - r.left, top: line.top - r.up, right: line.right + r.right, bottom: line.bottom + r.down })
const meets = (a: Rect, b: Rect) => a.left < b.right - 1e-9 && b.left < a.right - 1e-9 && a.top < b.bottom - 1e-9 && b.top < a.bottom - 1e-9

describe('paragraph targets on touch', () => {
  const page = { top: 0, bottom: 842 }

  test('a line standing alone grows evenly to the minimum height', () => {
    const line = rect(70, 100, 400, 109)
    const [reach] = touchReach([line], 44, page)
    expect(reach).toEqual({ up: 17.5, down: 17.5, left: 0, right: 0 })
  })

  test('a line already high enough keeps its height', () => {
    expect(touchReach([rect(70, 100, 400, 160)], 44, page)).toEqual([{ up: 0, down: 0, left: 0, right: 0 }])
  })

  test('dense text: the outer lines grow into the free paper, the middle line takes the gaps they leave; nothing overlaps', () => {
    // Dense text: 9 high, 16 apart; at 62 % on a phone 44 px are 71 units, far more than the leading.
    const lines = [rect(70, 100, 400, 109), rect(70, 116, 400, 125), rect(70, 132, 400, 141)]
    const reach = touchReach(lines, 71, page)
    const bands = lines.map((line, i) => band(line, reach[i]))
    expect(bands[0]).toEqual({ top: 100 - 62, bottom: 109 })
    expect(bands[1]).toEqual({ top: 109, bottom: 132 })
    expect(bands[2]).toEqual({ top: 132, bottom: 141 + 62 })
  })

  test('between two lines that both still need the gap, it is shared halfway', () => {
    // No free paper anywhere: the page ends at the outer lines.
    const lines = [rect(70, 100, 400, 109), rect(70, 116, 400, 125), rect(70, 132, 400, 141)]
    const reach = touchReach(lines, 71, { top: 100, bottom: 141 })
    const bands = lines.map((line, i) => band(line, reach[i]))
    expect(bands[0]).toEqual({ top: 100, bottom: 112.5 })
    expect(bands[1]).toEqual({ top: 112.5, bottom: 128.5 })
    expect(bands[2]).toEqual({ top: 128.5, bottom: 141 })
  })

  test('what one side cannot take, the other side takes; the small gap between two lines is still shared halfway', () => {
    const lines = [rect(70, 100, 400, 109), rect(70, 113, 400, 122)]
    const [first] = touchReach(lines, 44, page)
    expect(first.down).toBe(2)
    expect(first.up).toBe(35)
  })

  test('only lines that share some width are neighbours (columns side by side)', () => {
    const left = rect(50, 100, 250, 109), right = rect(300, 104, 500, 113)
    const free = { up: 17.5, down: 17.5, left: 0, right: 0 }
    expect(touchReach([left, right], 44, page)).toEqual([free, free])
  })

  test('lines whose boxes overlap (tight leading) do not grow into each other', () => {
    const lines = [rect(70, 100, 400, 113.75), rect(70, 113, 400, 126.75)]
    const reach = touchReach(lines, 44, page)
    expect(reach[0].down).toBe(0)
    expect(reach[1].up).toBe(0)
  })

  test('a target never leaves the page', () => {
    const [reach] = touchReach([rect(70, 5, 400, 14)], 44, page)
    expect(reach.up).toBe(5)
    expect(reach.down).toBe(30)
  })

  // T26.10: free paper instead of the neighbour paragraph.
  test('a heading between paragraphs that are already high enough takes both whole gaps, the paragraphs none of them', () => {
    const above = [rect(70, 6, 400, 16), rect(70, 18, 400, 28), rect(70, 30, 400, 40), rect(70, 42, 400, 52)]
    const heading = rect(70, 60, 150, 70)
    const below = [rect(70, 80, 400, 90), rect(70, 92, 400, 102), rect(70, 104, 400, 114), rect(70, 116, 400, 126)]
    const reach = touchReach([...above, heading, ...below], 44, page, ['a', 'a', 'a', 'a', 'h', 'p', 'p', 'p', 'p'])
    expect(reach[4]).toMatchObject({ up: 8, down: 10 })
    expect(reach[3].down).toBe(0)
    expect(reach[5].up).toBe(0)
  })

  test('a heading with free paper above grows there and leaves the gap below to its paragraph', () => {
    const heading = rect(70, 200, 150, 210), paragraph = [rect(70, 220, 400, 230), rect(70, 232, 400, 242)]
    const reach = touchReach([heading, ...paragraph], 44, page, ['h', 'p', 'p'])
    expect(reach[0].up + reach[0].down).toBeGreaterThanOrEqual(34)
    expect(reach[0].up).toBe(34)
    expect(reach[0].down + reach[1].up).toBeLessThanOrEqual(10)
  })

  test('in a gap between two paragraphs that both need it, the lower one (a heading) goes first', () => {
    // Heading 10 high, 50 free above it, a two-line paragraph (also short of 44) above that, dense text below.
    const above = [rect(70, 100, 400, 110), rect(70, 112, 400, 122)]
    const heading = rect(70, 172, 150, 182)
    const below = [rect(70, 186, 400, 196), rect(70, 198, 400, 208)]
    const reach = touchReach([...above, heading, ...below], 44, { top: 90, bottom: 212 }, ['a', 'a', 'h', 'b', 'b'])
    expect(reach[2].up + reach[2].down + 10).toBeGreaterThanOrEqual(44)
    expect(reach[1].down + reach[2].up).toBeLessThanOrEqual(50)
    expect(reach[2].down + reach[3].up).toBeLessThanOrEqual(4)
  })

  test('between two needy neighbours without free paper the gap is shared halfway', () => {
    const lines = [rect(70, 100, 400, 109), rect(70, 120, 150, 129), rect(70, 140, 400, 149)]
    const reach = touchReach(lines, 71, { top: 100, bottom: 149 }, ['a', 'h', 'b'])
    expect(reach[1]).toMatchObject({ up: 5.5, down: 5.5 })
  })

  test('a neighbour that needs less than half leaves the rest to the line that needs more', () => {
    // Gap 20: the upper line needs 16 below (no room above), the lower one 8 above (it has room below).
    const upper = rect(70, 0, 400, 12), lower = rect(70, 32, 400, 64)
    const reach = touchReach([upper, lower], 44, { top: 0, bottom: 72 }, ['a', 'b'])
    expect(reach[0].up).toBe(0)
    expect(reach[1].up + reach[0].down).toBeLessThanOrEqual(20)
    expect(reach[0].down).toBe(20 - reach[1].up)
    expect(reach[0].down).toBeGreaterThan(10)
  })

  test('lines of one paragraph share the space between them halfway and count as one target', () => {
    const lines = [rect(70, 100, 400, 120), rect(70, 124, 400, 144)]
    const reach = touchReach(lines, 44, page, ['p', 'p'])
    expect(reach[0].down).toBe(2)
    expect(reach[1].up).toBe(2)
    // Together 44 high already: nothing more outside.
    expect(reach[0].up).toBe(0)
    expect(reach[1].down).toBe(0)
  })

  test('a very short line such as „Name:“ also grows to the minimum width, evenly into free paper', () => {
    const [reach] = touchReach([rect(70, 100, 90, 109)], 44, page)
    expect(reach.left).toBe(12)
    expect(reach.right).toBe(12)
  })

  test('it grows sideways only halfway to a word in the same row, the rest on the free side', () => {
    const label = rect(70, 100, 90, 109), word = rect(94, 100, 200, 109)
    const [reach] = touchReach([label, word], 44, page)
    expect(reach.right).toBe(2)
    expect(reach.left).toBe(22)
  })

  test('grown sideways it never covers a neighbour that only the wider target meets', () => {
    const label = rect(70, 100, 90, 109), above = rect(95, 80, 300, 89)
    const reach = touchReach([label, above], 44, page)
    expect(meets(target(label, reach[0]), target(above, reach[1]))).toBe(false)
    expect(meets(target(label, reach[0]), above)).toBe(false)
  })

  test('sideways it stays on the page when a page width is given', () => {
    const [reach] = touchReach([rect(2, 100, 22, 109)], 44, { top: 0, bottom: 842, left: 0, right: 595 })
    expect(reach.left).toBe(2)
    expect(reach.right).toBe(22)
  })

  test('no two targets ever overlap in a dense mixed page', () => {
    const lines = [rect(70, 40, 160, 56), rect(70, 62, 500, 73), rect(70, 75, 480, 86), rect(70, 88, 300, 99),
      rect(70, 108, 130, 119), rect(70, 121, 500, 132), rect(70, 160, 100, 171), rect(110, 160, 300, 171)]
    const groups = ['t', 'p', 'p', 'p', 'h', 'q', 'n', 'l']
    const reach = touchReach(lines, 71, page, groups)
    const targets = lines.map((line, i) => target(line, reach[i]))
    for (let i = 0; i < lines.length; i++) for (let j = 0; j < lines.length; j++) {
      if (i === j || groups[i] === groups[j]) continue
      expect(meets(targets[i], targets[j]), `${i} / ${j}`).toBe(false)
      expect(meets(targets[i], lines[j]), `${i} on line ${j}`).toBe(false)
    }
  })
})

describe('the handles of a selected textbox', () => {
  const box = rect(200, 300, 340, 322)
  const handle = { size: 22, gap: 6 }

  test('beside the box where the paper is free', () => {
    expect(handlePlaces(box, [], handle)).toEqual({ grip: 'beside', rotate: 'beside', besideTop: 0 })
  })

  test('a form label left of the box sends the grip below it, the free right side keeps the rotation handle', () => {
    const label = rect(150, 304, 196, 318)
    expect(handlePlaces(box, [label], handle)).toMatchObject({ grip: 'below', rotate: 'beside' })
  })

  test('text below too: the grip goes above the box', () => {
    const label = rect(150, 304, 196, 318), below = rect(150, 330, 330, 340)
    expect(handlePlaces(box, [label, below], handle)).toMatchObject({ grip: 'above', rotate: 'beside' })
  })

  test('text on every side: the handles stay beside the box', () => {
    const text = [rect(100, 280, 500, 298), rect(100, 304, 196, 318), rect(344, 304, 500, 318), rect(100, 324, 500, 350)]
    expect(handlePlaces(box, text, handle)).toMatchObject({ grip: 'beside', rotate: 'beside' })
  })

  test('off the page is free paper too: the handles may stand beside the page edge', () => {
    expect(handlePlaces(rect(4, 300, 150, 322), [], handle).grip).toBe('beside')
  })

  // T26.10
  test('a low box: the handles beside it end on its baseline, so they stay off a form line under the text', () => {
    const low = rect(200, 300, 340, 314) // 14 high, baseline at 311
    expect(handlePlaces(low, [], handle, { baseline: 311 }).besideTop).toBe(311 - 22 - 300)
    // A box taller than the handle keeps them at its top.
    expect(handlePlaces(box, [], handle, { baseline: 330 }).besideTop).toBe(0)
  })

  test('ink on the page (a form line) counts like text', () => {
    const line = rect(330, 318, 600, 319)
    const ink = (spot: Rect) => meets(spot, line)
    expect(handlePlaces(box, [], handle, { ink }).rotate).not.toBe('beside')
  })

  test('a turned box gets its handles placed freely too, checked where they stand turned on the page', () => {
    // Turned 90° clockwise around its top left corner: the box now hangs down from (200, 300), its right side points down.
    const turn = { rotation: 90, origin: { x: 200, y: 300 } }
    const free = handlePlaces(box, [], handle, turn)
    expect(free).toMatchObject({ grip: 'beside', rotate: 'beside' })
    // Text where the turned „beside“ spot of the rotation handle lies (below the hanging box).
    const spot = spotOnPage(rect(346, 300, 368, 322), turn.origin, 90)
    const blocked = handlePlaces(box, [spot], handle, turn)
    expect(blocked.rotate).not.toBe('beside')
  })

  test('spotOnPage turns a spot clockwise around the origin and returns its box on the page', () => {
    const turned = spotOnPage(rect(10, 0, 20, 4), { x: 0, y: 0 }, 90)
    expect(turned.left).toBeCloseTo(-4)
    expect(turned.right).toBeCloseTo(0)
    expect(turned.top).toBeCloseTo(10)
    expect(turned.bottom).toBeCloseTo(20)
    expect(spotOnPage(rect(1, 2, 3, 4), { x: 9, y: 9 }, 0)).toEqual(rect(1, 2, 3, 4))
  })
})
