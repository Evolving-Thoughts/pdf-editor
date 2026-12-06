// T26.4: overlapping areas. The bar of one area must not draw its edge inside another area,
// otherwise the verifier rightly reports a path under that area and the page falls back.
import { describe, expect, test } from 'vitest'
import { cleanFonts } from '../../src/core/redaction/fontClean'
import { removeUnderAreas } from '../../src/core/redaction/remove'
import { barOutlines } from '../../src/core/redaction/removeBars'
import { verifyRedaction, type VerifyArea } from '../../src/core/redaction/verify'
import { fixture } from './redactionVerifyFixture'

const split = (area: VerifyArea): VerifyArea[] => {
  const half = area.width * 0.6
  return [{ ...area, width: half }, { ...area, x: area.x + area.width - half, width: half, y: area.y - 1, height: area.height + 2 }]
}

describe('overlapping areas', () => {
  test('two overlapping areas over one word: removed precisely, the bars pass the verifier', async () => {
    const f = await fixture('R1'), areas = split(f.areas[0])
    const { bytes, plans } = await removeUnderAreas(f.bytes, areas)
    expect(plans.map(p => p.kind)).toEqual(['precise'])
    const report = await verifyRedaction((await cleanFonts(bytes)).bytes, areas, f.canaries)
    expect(report.findings).toEqual([])
  })
  test('the outline of a union has no edge inside any of its boxes', () => {
    const boxes = [{ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 5, y0: 5, x1: 15, y1: 15 }, { x0: 20, y0: 0, x1: 30, y1: 4 }]
    const loops = barOutlines(boxes)
    expect(loops).toHaveLength(2)
    for (const loop of loops) for (let i = 0; i < loop.length; i++) {
      const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length], mx = (ax + bx) / 2, my = (ay + by) / 2
      expect(ax === bx || ay === by).toBe(true)
      for (const b of boxes) expect(mx > b.x0 && mx < b.x1 && my > b.y0 && my < b.y1).toBe(false)
    }
    // Same area as the union: 100 + 100 - 25 + 40.
    const area = loops.reduce((sum, loop) => sum + loop.reduce((s, [x, y], i) => { const [nx, ny] = loop[(i + 1) % loop.length]; return s + (x * ny - nx * y) / 2 }, 0), 0)
    expect(Math.abs(area)).toBeCloseTo(215)
  })
  test('a box inside another adds no edge', () => {
    expect(barOutlines([{ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 2, y0: 2, x1: 4, y1: 4 }])).toEqual([[[0, 0], [10, 0], [10, 10], [0, 10]]])
  })
})
