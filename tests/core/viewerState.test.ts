import { expect, test } from 'vitest'
import { fitWidthZoom, MAX_ZOOM, MIN_ZOOM, zoomIn, zoomOut } from '../../src/core/viewerState'

test('zoom is clamped to the allowed bounds', () => {
  expect(zoomOut(MIN_ZOOM)).toBe(MIN_ZOOM)
  expect(zoomIn(MAX_ZOOM)).toBe(MAX_ZOOM)
})

test('zoom changes in steps', () => {
  expect(zoomIn(1)).toBeCloseTo(1.25)
  expect(zoomOut(1)).toBeCloseTo(0.75)
})

test('zooming out reaches a quarter for the overview, and back in the same steps (T25.6)', () => {
  expect(MIN_ZOOM).toBe(0.25)
  const out = [1]
  while (out.at(-1)! > MIN_ZOOM) out.push(zoomOut(out.at(-1)!))
  expect(out).toEqual([1, 0.75, 0.5, 0.25])
  expect(zoomIn(0.25)).toBeCloseTo(0.5)
  // From a fitted value off the steps, the last step out stops at the bound instead of going below it.
  expect(zoomOut(0.37)).toBe(MIN_ZOOM)
})

test('fit to width uses the widest page and stays within the bounds', () => {
  expect(fitWidthZoom(900, [600, 450])).toBe(1.5)
  expect(fitWidthZoom(1000, [612])).toBe(1.63)
  expect(fitWidthZoom(100, [600])).toBe(MIN_ZOOM)
  expect(fitWidthZoom(10000, [100])).toBe(MAX_ZOOM)
  expect(fitWidthZoom(800, [])).toBeNull()
  expect(fitWidthZoom(0, [600])).toBeNull()
})
