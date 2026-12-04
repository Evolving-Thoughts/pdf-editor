import { expect, test } from 'vitest'
import { closeParagraph, NOT_ZOOMED, openParagraph, paragraphWidthZoom } from '../../src/core/paragraphZoom'
import { MAX_ZOOM } from '../../src/core/viewerState'

test('the paragraph fills the available width, with a small margin on both sides', () => {
  // 374 px for a paragraph of 360 pt plus 2 × 6 pt margin.
  expect(paragraphWidthZoom(374, 360)).toBe(1.0)
  expect(paragraphWidthZoom(374, 170)).toBe(2.05)
  expect(paragraphWidthZoom(374, 20)).toBe(MAX_ZOOM)
  expect(paragraphWidthZoom(0, 360)).toBeNull()
  expect(paragraphWidthZoom(374, 0)).toBeNull()
})

test('opening a paragraph zooms in and remembers the zoom before; closing gives it back', () => {
  const opened = openParagraph(NOT_ZOOMED, .62, 1.0)
  expect(opened).toEqual({ state: { kind: 'zoomed', before: .62, zoom: 1.0 }, zoom: 1.0 })
  expect(closeParagraph(opened.state, 1.0)).toEqual({ state: NOT_ZOOMED, zoom: .62 })
})

test('a paragraph that already fits does not change the zoom', () => {
  expect(openParagraph(NOT_ZOOMED, 1.5, 1.0)).toEqual({ state: NOT_ZOOMED, zoom: 1.5 })
  expect(openParagraph(NOT_ZOOMED, 1.0, 1.004)).toEqual({ state: NOT_ZOOMED, zoom: 1.0 })
  expect(openParagraph(NOT_ZOOMED, .62, null)).toEqual({ state: NOT_ZOOMED, zoom: .62 })
  expect(closeParagraph(NOT_ZOOMED, 1.5)).toEqual({ state: NOT_ZOOMED, zoom: 1.5 })
})

test('moving to the next paragraph keeps the zoom from before the first one', () => {
  const first = openParagraph(NOT_ZOOMED, .62, 1.4)
  const wider = openParagraph(first.state, first.zoom, 1.0)
  expect(wider).toEqual({ state: { kind: 'zoomed', before: .62, zoom: 1.0 }, zoom: 1.0 })
  expect(closeParagraph(wider.state, 1.0).zoom).toBe(.62)
  // A paragraph wider than the screen at the zoom before: back to that zoom, nothing remembered.
  expect(openParagraph(wider.state, 1.0, .5)).toEqual({ state: NOT_ZOOMED, zoom: .62 })
})

test('a zoom chosen by hand while a paragraph is open stays', () => {
  const opened = openParagraph(NOT_ZOOMED, .62, 1.0)
  expect(closeParagraph(opened.state, 1.25)).toEqual({ state: NOT_ZOOMED, zoom: 1.25 })
  expect(openParagraph(opened.state, 1.25, 1.6)).toEqual({ state: NOT_ZOOMED, zoom: 1.25 })
})
