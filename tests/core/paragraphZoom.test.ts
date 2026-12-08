import { expect, test } from 'vitest'
import { caretScroll, closeParagraph, cssTime, holdSide, NOT_ZOOMED, openParagraph, paragraphWidthZoom, paragraphZoomFor, READING_SIZE, readingZoom, refitParagraph, releaseSide, SIDE_FREE, zoomFlight } from '../../src/core/paragraphZoom'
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

test('a short paragraph (a heading) opens at reading size, not at its width', () => {
  // A heading of 170 pt at 18 pt would fill the screen at 205 %; its text stays at 16 px instead.
  expect(paragraphZoomFor(374, 170, 18)).toBe(.88)
  expect(paragraphZoomFor(374, 170, 18)! * 18).toBeLessThanOrEqual(READING_SIZE)
  // Body text wider than the screen at reading size: the width decides.
  expect(paragraphZoomFor(374, 360, 11)).toBe(1.0)
  // Small print may be zoomed further, up to its reading size.
  expect(paragraphZoomFor(374, 120, 8)).toBe(2)
  expect(paragraphZoomFor(0, 170, 18)).toBeNull()
  expect(readingZoom(18)).toBe(.88)
})

test('the caret is kept in view with some room around it; the view only moves when it has to', () => {
  // A view 390 px wide at scrollLeft 0, room 40 px.
  expect(caretScroll(0, 390, 200, 40)).toBe(0)
  expect(caretScroll(0, 390, 380, 40)).toBe(30)
  expect(caretScroll(300, 390, 320, 40)).toBe(280)
  expect(caretScroll(300, 390, 10, 40)).toBe(0)
})

test('a paragraph that fits the view stays whole in it while the caret moves (T27.3)', () => {
  // The critique at 390 px: the paragraph from 69 to 433 px of the content (364 px), the view at scrollLeft 57.
  const paragraph = { left: 69, right: 433 }
  // The caret wraps to the start of the next line at 75 px: without the paragraph the view would go to 27 and cut 16 px of line ends.
  expect(caretScroll(57, 390, 75, 48)).toBe(27)
  expect(caretScroll(57, 390, 75, 48, paragraph)).toBe(43)
  // At the end of a line the view goes no further than to the paragraph's left edge.
  expect(caretScroll(0, 390, 420, 48, paragraph)).toBe(69)
  // Where it stands already whole, nothing moves.
  expect(caretScroll(50, 390, 300, 48, paragraph)).toBe(50)
})

test('a paragraph wider than the view is followed with the caret, but never past its edges', () => {
  const heading = { left: 40, right: 900 }
  expect(caretScroll(300, 390, 880, 48, heading)).toBe(510)
  expect(caretScroll(300, 390, 60, 48, heading)).toBe(40)
  expect(caretScroll(300, 390, 500, 48, heading)).toBe(300)
})

test('opening a paragraph remembers where the view stood sideways; leaving gives it back once', () => {
  const held = holdSide(SIDE_FREE, 0)
  expect(held).toEqual({ kind: 'held', left: 0 })
  // The next paragraph keeps the place from before the first one.
  expect(holdSide(held, 120)).toBe(held)
  expect(releaseSide(held)).toEqual({ state: SIDE_FREE, left: 0 })
  expect(releaseSide(SIDE_FREE)).toEqual({ state: SIDE_FREE, left: null })
})

test('the room changed while a paragraph is zoomed (phone turned): it stays zoomed, fitted to the new width (T26.14)', () => {
  const zoomed = openParagraph(NOT_ZOOMED, .62, 1.4)
  // The page fits the new width at 1.0 instead of .62; the paragraph now fills it at 2.1.
  expect(refitParagraph(zoomed.state, 1.4, 1, 2.1)).toEqual({ state: { kind: 'zoomed', before: 1, zoom: 2.1 }, zoom: 2.1 })
  // Closing then gives back the new fit, not the old one.
  const turned = refitParagraph(zoomed.state, 1.4, 1, 2.1)!
  expect(closeParagraph(turned.state, 2.1)).toEqual({ state: NOT_ZOOMED, zoom: 1 })
})

test('a refit that would not zoom in any more gives the new fit, without a zoom to take back', () => {
  const zoomed = openParagraph(NOT_ZOOMED, .62, 1.4).state
  expect(refitParagraph(zoomed, 1.4, 1, .9)).toEqual({ state: NOT_ZOOMED, zoom: 1 })
  expect(refitParagraph(zoomed, 1.4, 1, null)).toEqual({ state: NOT_ZOOMED, zoom: 1 })
})

test('a zoom that is not the paragraph’s is left to the page: none held, or changed by hand', () => {
  expect(refitParagraph(NOT_ZOOMED, 1, 1.2, 2)).toBeNull()
  expect(refitParagraph(openParagraph(NOT_ZOOMED, .62, 1.4).state, 1.75, 1, 2.1)).toBeNull()
})

test('the zoom ride starts with the stage at the new zoom drawn where the paragraph stood before (T26.14)', () => {
  // Before: the paragraph 200 px wide at (20, 300) in the view. After: the stage at (-150, -400), the paragraph 400 px wide at (160, 700) on it.
  const flight = zoomFlight({ left: 20, top: 300, width: 200 }, { left: -150, top: -400 }, { left: 160, top: 700, width: 400 })
  expect(flight).toEqual({ x: 90, y: 350, scale: .5 })
  // Check: the paragraph's corner lands where it stood.
  expect(-150 + flight.x + flight.scale * 160).toBe(20)
  expect(-400 + flight.y + flight.scale * 700).toBe(300)
})

test('motion tokens are read from CSS times', () => {
  expect(cssTime('.22s')).toBe(220)
  expect(cssTime(' 0.12s ')).toBe(120)
  expect(cssTime('160ms')).toBe(160)
  expect(cssTime('')).toBe(0)
  expect(cssTime('fast')).toBe(0)
})

test('a paragraph that would zoom in by less than a quarter keeps the zoom: a small step does not help reading, it only jumps (T28.2)', () => {
  // The critique at 390 px: the page at 62 %, the paragraph would open at 72 %.
  expect(openParagraph(NOT_ZOOMED, .62, .72)).toEqual({ state: NOT_ZOOMED, zoom: .62 })
  // A quarter more is worth it.
  expect(openParagraph(NOT_ZOOMED, .62, .78)).toEqual({ state: { kind: 'zoomed', before: .62, zoom: .78 }, zoom: .78 })
  // The next paragraph counts from the zoom before the first one: back to it rather than a small step.
  const first = openParagraph(NOT_ZOOMED, .62, 1.0)
  expect(openParagraph(first.state, 1.0, .7)).toEqual({ state: NOT_ZOOMED, zoom: .62 })
  // The same after the phone turned.
  expect(refitParagraph(first.state, 1.0, 1, 1.1)).toEqual({ state: NOT_ZOOMED, zoom: 1 })
})
