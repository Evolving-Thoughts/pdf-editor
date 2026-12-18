import { expect, test } from 'vitest'
import { handedPage, largestVisiblePage, pageView, polygonCenter, scrollToPoint, visibleArea, visibleCenter, Viewport } from '../../src/core/viewport'
import type { ScreenRect as Box } from '../../src/core/rects'

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height })
const view = box(0, 0, 100, 100)

test('only the part inside the view counts', () => {
  expect(visibleArea(box(50, 50, 100, 100), view)).toBe(2500)
  expect(visibleArea(box(200, 0, 10, 10), view)).toBe(0)
})

test('the largest visible page wins, and without one the fallback stands', () => {
  const pages = [{ index: 0, box: box(0, -90, 100, 100) }, { index: 1, box: box(0, 10, 100, 100) }]
  expect(largestVisiblePage(pages, view, 7)).toBe(1)
  expect(largestVisiblePage([{ index: 0, box: box(0, 500, 10, 10) }], view, 7)).toBe(7)
})

test('Text ändern takes over the page the reader sees most of, with the place of its top edge (T27.3)', () => {
  // The critique at 390 px, scrolled 250 px: the end of page 1 and the start of page 2 in a view from 56 to 740 px.
  const scroller = box(0, 56, 390, 684)
  const middle = [{ index: 0, box: box(12, -170, 366, 522) }, { index: 1, box: box(12, 368, 366, 522) }, { index: 2, box: box(12, 906, 366, 522) }]
  expect(handedPage(middle, scroller, 0)).toEqual({ index: 1, top: 368 })
  // More of page 1 in the view: page 1, its top above the view.
  const higher = [{ index: 0, box: box(12, -20, 366, 522) }, { index: 1, box: box(12, 518, 366, 522) }]
  expect(handedPage(higher, scroller, 1)).toEqual({ index: 0, top: -20 })
})

test('without a visible page the remembered page is taken over from its start', () => {
  expect(handedPage([{ index: 0, box: box(0, 900, 100, 100) }], view, 3)).toEqual({ index: 3, top: undefined })
  expect(handedPage([], view, 0)).toEqual({ index: 0, top: undefined })
})

test('the center of the visible part is given in page points, y upwards', () => {
  expect(visibleCenter(box(0, -100, 400, 400), view, 2, 200)).toEqual({ x: 25, y: 125 })
})

test('a polygon has its center at the mean of its corners', () => {
  expect(polygonCenter([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 0, y: 2 }])).toEqual({ x: 2, y: 1 })
})

test('a point lands in the middle of the view', () => {
  expect(scrollToPoint({ x: 10, y: 20 }, box(0, 0, 100, 100), view, 2, { width: 100, height: 100 })).toEqual({ left: -30, top: -10 })
})

test('a panel over the view moves the point below it, one beside the center does not', () => {
  const client = { width: 100, height: 100 }
  expect(scrollToPoint({ x: 0, y: 0 }, view, view, 1, client, box(0, 0, 100, 42)).top).toBe(-75)
  expect(scrollToPoint({ x: 0, y: 0 }, view, view, 1, client, box(70, 0, 30, 42)).top).toBe(-50)
})

test('a sheet at the bottom of the view (phones) moves the point into the part above it', () => {
  const client = { width: 100, height: 100 }
  expect(scrollToPoint({ x: 0, y: 0 }, view, view, 1, client, box(0, 60, 100, 40)).top).toBe(-26)
})

test('the visible part of a page in page points, origin top left (T28.1)', () => {
  expect(pageView(box(0, -100, 400, 400), view, 2)).toEqual({ left: 0, top: 50, right: 50, bottom: 100 })
  expect(pageView(box(20, 10, 40, 40), view, 1)).toEqual({ left: 0, top: 0, right: 40, bottom: 40 })
})

test('a document saved on under another id (conflict copy) keeps its zoom when its pages are loaded again (Gemini review 2)', () => {
  const viewport = new Viewport({
    scroller: () => ({ box: box(0, 0, 300, 800), width: 300, height: 800, padding: 0 }), page: () => null, pages: () => [], viewedPage: () => 0,
    pageWidths: () => [600], scrollTo: () => {}, scrollSteadily: () => {}, placeTop: () => 0, reveal: () => {}, frame: () => () => {},
  })
  const shown = {}, rebuilt = {}
  viewport.loaded(shown, 'd1')
  viewport.zoomIn()
  const chosen = viewport.zoom
  viewport.loaded(shown, 'kopie')
  viewport.loaded(rebuilt, 'kopie')
  expect(viewport.zoom).toBe(chosen)
})
