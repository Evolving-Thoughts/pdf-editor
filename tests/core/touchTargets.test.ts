import { describe, expect, test } from 'vitest'
import { handlePlaces, touchReach } from '../../src/core/touchTargets'
import type { Rect } from '../../src/core/pageMargin'

const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom })
const band = (line: Rect, reach: { up: number; down: number }) => ({ top: line.top - reach.up, bottom: line.bottom + reach.down })

describe('paragraph targets on touch', () => {
  const page = { top: 0, bottom: 842 }

  test('a line standing alone grows evenly to the minimum height', () => {
    const line = rect(70, 100, 400, 109)
    const [reach] = touchReach([line], 44, page)
    expect(reach).toEqual({ up: 17.5, down: 17.5 })
  })

  test('a line already high enough keeps its height', () => {
    expect(touchReach([rect(70, 100, 400, 160)], 44, page)).toEqual([{ up: 0, down: 0 }])
  })

  test('a target stops halfway to the next line above or below, so neighbours never overlap', () => {
    // Dense text: 9 high, 16 apart; at 62 % on a phone 44 px are 71 units, far more than the leading.
    const lines = [rect(70, 100, 400, 109), rect(70, 116, 400, 125), rect(70, 132, 400, 141)]
    const reach = touchReach(lines, 71, page)
    const bands = lines.map((line, i) => band(line, reach[i]))
    expect(bands[0].bottom).toBeCloseTo(112.5)
    expect(bands[1]).toEqual({ top: 112.5, bottom: 128.5 })
    expect(bands[2].top).toBeCloseTo(128.5)
    // Outer lines take what is missing from the free side.
    expect(bands[0].top).toBeCloseTo(100 - (71 - 9 - 3.5))
    expect(bands[2].bottom).toBeCloseTo(141 + (71 - 9 - 3.5))
  })

  test('what one side cannot take, the other side takes', () => {
    const lines = [rect(70, 100, 400, 109), rect(70, 113, 400, 122)]
    const [first] = touchReach(lines, 44, page)
    expect(first.down).toBe(2)
    expect(first.up).toBe(33)
  })

  test('only lines that share some width are neighbours (columns side by side)', () => {
    const left = rect(50, 100, 250, 109), right = rect(300, 104, 500, 113)
    expect(touchReach([left, right], 44, page)).toEqual([{ up: 17.5, down: 17.5 }, { up: 17.5, down: 17.5 }])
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
})

describe('the handles of a selected textbox', () => {
  const box = rect(200, 300, 340, 322)
  const handle = { size: 22, gap: 6 }

  test('beside the box where the paper is free', () => {
    expect(handlePlaces(box, [], handle)).toEqual({ grip: 'beside', rotate: 'beside' })
  })

  test('a form label left of the box sends the grip below it, the free right side keeps the rotation handle', () => {
    const label = rect(150, 304, 196, 318)
    expect(handlePlaces(box, [label], handle)).toEqual({ grip: 'below', rotate: 'beside' })
  })

  test('text below too: the grip goes above the box', () => {
    const label = rect(150, 304, 196, 318), below = rect(150, 330, 330, 340)
    expect(handlePlaces(box, [label, below], handle)).toEqual({ grip: 'above', rotate: 'beside' })
  })

  test('text on every side: the handles stay beside the box', () => {
    const text = [rect(100, 280, 500, 298), rect(100, 304, 196, 318), rect(344, 304, 500, 318), rect(100, 324, 500, 350)]
    expect(handlePlaces(box, text, handle)).toEqual({ grip: 'beside', rotate: 'beside' })
  })

  test('off the page is free paper too: the handles may stand beside the page edge', () => {
    expect(handlePlaces(rect(4, 300, 150, 322), [], handle).grip).toBe('beside')
  })
})
