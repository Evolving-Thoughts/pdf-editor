import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { findSheet, guessCorners, measureSkew } from '../../src/core/scan/findSheet'
import { fullQuad, homography, project, type Quad } from '../../src/core/scan/geometry'
import { grayOf, warp, type Rgba } from '../../src/core/scan/raster'
import { straightSize } from '../../src/core/scan/scanPages'
import { cornerError, FRAME_INSET, greyAt, photo, turnedScan } from './scanFixture'

const W = 900, H = 1200
const diagonal = Math.hypot(W, H)

/** Darkest column (or row) in a band: where the frame line runs. */
function darkest(image: Rgba, along: 'x' | 'y', at: number, from: number, to: number) {
  let best = from, value = 256
  for (let i = Math.floor(from); i <= Math.ceil(to); i++) {
    const grey = along === 'x' ? greyAt(image, i, at) : greyAt(image, at, i)
    if (grey < value) { value = grey; best = i }
  }
  return best
}

/** The straightened sheet's frame runs straight and at its place: checked along each of its four lines. */
function expectStraight(out: Rgba) {
  const { width, height } = out, tolerance = 0.012
  for (const share of [0.25, 0.4, 0.5, 0.6, 0.75]) {
    const y = height * share, x = width * share
    expect(Math.abs(darkest(out, 'x', y, width * 0.04, width * 0.16) / width - FRAME_INSET)).toBeLessThan(tolerance)
    expect(Math.abs(darkest(out, 'x', y, width * 0.84, width * 0.96) / width - (1 - FRAME_INSET))).toBeLessThan(tolerance)
    expect(Math.abs(darkest(out, 'y', x, height * 0.04, height * 0.16) / height - FRAME_INSET)).toBeLessThan(tolerance)
    expect(Math.abs(darkest(out, 'y', x, height * 0.84, height * 0.96) / height - (1 - FRAME_INSET))).toBeLessThan(tolerance)
  }
}

describe('finding the sheet in a photo (T39.10)', () => {
  const cases: [string, Quad][] = [
    ['seen at a slant (perspective)', [{ x: 150, y: 110 }, { x: 760, y: 170 }, { x: 830, y: 1080 }, { x: 70, y: 1010 }]],
    ['turned by about 20 degrees', [{ x: 260, y: 90 }, { x: 800, y: 290 }, { x: 590, y: 1110 }, { x: 60, y: 900 }]],
    ['small and far away', [{ x: 300, y: 380 }, { x: 600, y: 400 }, { x: 610, y: 820 }, { x: 290, y: 800 }]],
  ]
  for (const [name, corners] of cases) {
    it(`finds the corners of a sheet ${name} within 1 % of the picture's diagonal, and the straightened page is straight`, () => {
      const image = photo(W, H, corners)
      const guess = findSheet(image)
      expect(guess.kind).toBe('sheet')
      expect(cornerError(guess.quad, corners) / diagonal).toBeLessThan(0.01)
      const size = straightSize(guess.quad)
      expectStraight(warp(image, guess.quad, size.width, size.height))
    })
  }

  it('without a sheet that stands out it says so and offers the whole picture', () => {
    const plain = photo(W, H, [{ x: -50, y: -50 }, { x: W + 50, y: -50 }, { x: W + 50, y: H + 50 }, { x: -50, y: H + 50 }])
    expect(findSheet(plain)).toEqual({ kind: 'none', quad: fullQuad(W, H) })
    const whiteOnWhite = photo(W, H, [{ x: 150, y: 110 }, { x: 760, y: 170 }, { x: 830, y: 1080 }, { x: 70, y: 1010 }], { background: 236, lightFall: 0 })
    expect(findSheet(whiteOnWhite).kind).toBe('none')
    const grey: Rgba = { width: 200, height: 300, data: new Uint8ClampedArray(200 * 300 * 4).fill(128) }
    expect(findSheet(grey)).toEqual({ kind: 'none', quad: fullQuad(200, 300) })
  })
})

describe('straightening a scanned page (T39.10)', () => {
  it('measures how far the lines of a flat scan are turned', () => {
    for (const degrees of [-4, 2.5, 6]) expect(Math.abs(measureSkew(grayOf(turnedScan(600, 800, degrees))) - degrees)).toBeLessThan(0.3)
    expect(measureSkew(grayOf(turnedScan(600, 800, 0)))).toBe(0)
  })

  it('a turned page gets the turned rectangle as corners, and straightening it brings the frame back in line', () => {
    const image = turnedScan(600, 800, 3)
    const guess = guessCorners(image, 'page')
    expect(guess.kind).toBe('skew')
    if (guess.kind !== 'skew') return
    expect(guess.degrees).toBeCloseTo(3, 0)
    for (const p of guess.quad) {
      expect(p.x).toBeGreaterThanOrEqual(-0.01); expect(p.x).toBeLessThanOrEqual(600.01)
      expect(p.y).toBeGreaterThanOrEqual(-0.01); expect(p.y).toBeLessThanOrEqual(800.01)
    }
    const out = warp(image, guess.quad, 600, 800)
    const rows = [300, 400, 500].map(y => darkest(out, 'x', y, 20, 110))
    expect(Math.max(...rows) - Math.min(...rows)).toBeLessThanOrEqual(2)
  })

  it('a straight page and a photo placed as a page are told apart', () => {
    expect(guessCorners(turnedScan(600, 800, 0), 'page').kind).toBe('none')
    expect(guessCorners(photo(W, H, [{ x: 150, y: 110 }, { x: 760, y: 170 }, { x: 830, y: 1080 }, { x: 70, y: 1010 }]), 'page').kind).toBe('sheet')
  })
})

describe('sizes and the perspective map', () => {
  it('snaps a nearly A4 sheet to A4 at 200 dpi and keeps other proportions', () => {
    expect(straightSize([{ x: 0, y: 0 }, { x: 1700, y: 0 }, { x: 1700, y: 2350 }, { x: 0, y: 2350 }])).toEqual({ width: 1654, height: 2339 })
    const receipt = straightSize([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 900 }, { x: 0, y: 900 }])
    expect(receipt.height / receipt.width).toBeCloseTo(3, 1)
    const landscape = straightSize([{ x: 0, y: 0 }, { x: 1400, y: 0 }, { x: 1400, y: 1000 }, { x: 0, y: 1000 }])
    expect(landscape.width).toBeGreaterThan(landscape.height)
  })

  it('the map takes each corner exactly where it was asked to', () => {
    const point = fc.record({ x: fc.double({ min: 0, max: 1000, noNaN: true }), y: fc.double({ min: 0, max: 1000, noNaN: true }) })
    fc.assert(fc.property(fc.tuple(point, point, point, point), jitter => {
      const from: Quad = [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: 3000 }, { x: 0, y: 3000 }]
      const to: Quad = [
        { x: jitter[0].x * 0.3, y: jitter[0].y * 0.3 }, { x: 1700 + jitter[1].x * 0.3, y: jitter[1].y * 0.3 },
        { x: 1700 + jitter[2].x * 0.3, y: 2700 + jitter[2].y * 0.3 }, { x: jitter[3].x * 0.3, y: 2700 + jitter[3].y * 0.3 },
      ]
      const h = homography(from, to)
      from.forEach((p, i) => {
        const q = project(h, p)
        expect(q.x).toBeCloseTo(to[i].x, 4)
        expect(q.y).toBeCloseTo(to[i].y, 4)
      })
    }), { numRuns: 200 })
  })
})
