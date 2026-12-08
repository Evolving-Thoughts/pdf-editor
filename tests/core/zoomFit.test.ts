import { expect, test } from 'vitest'
import { FREE, OPENED, WIDTH, openedZoom, zoomAfterResize, zoomForLoadedPdf } from '../../src/core/zoomFit'

test('a fitted page follows the room it gets, a hand-set zoom stays', () => {
  // „Breite“: always as wide as the room.
  expect(zoomAfterResize(WIDTH, 1.2, 0.9)).toBe(0.9)
  expect(zoomAfterResize(WIDTH, 0.9, 1.4)).toBe(1.4)
  // Fitted on opening: as wide as fits, never above 100 %.
  expect(zoomAfterResize(OPENED, 0.89, 0.52)).toBe(0.52)
  expect(zoomAfterResize(OPENED, 0.52, 1.6)).toBe(1)
  // Zoomed by hand: kept.
  expect(zoomAfterResize(FREE, 1.25, 0.6)).toBe(1.25)
})

test('without a measurable room the zoom stays', () => {
  expect(zoomAfterResize(WIDTH, 1.1, null)).toBe(1.1)
  expect(zoomAfterResize(OPENED, 0.7, null)).toBe(0.7)
})

test('opening a document fits it when it is wider than the room, else it keeps the zoom', () => {
  expect(openedZoom(1, 0.62)).toEqual({ zoom: 0.62, fit: OPENED })
  expect(openedZoom(1, 1.3)).toEqual({ zoom: 1, fit: OPENED })
  // A zoom set by hand before stays and is not fitted later.
  expect(openedZoom(1.5, 1.3)).toEqual({ zoom: 1.5, fit: FREE })
  expect(openedZoom(1.5, 0.62)).toEqual({ zoom: 0.62, fit: OPENED })
})

test('the same document loaded again keeps how its zoom is chosen; only a new document is fitted as opened', () => {
  // Fitted on the phone, the window is wide again before the refit, then the changed PDF arrives (T26 CI): back to 100 %, still fitted.
  expect(zoomForLoadedPdf('same', OPENED, 0.62, 1.61)).toEqual({ zoom: 1, fit: OPENED })
  expect(zoomForLoadedPdf('same', WIDTH, 0.9, 1.4)).toEqual({ zoom: 1.4, fit: WIDTH })
  expect(zoomForLoadedPdf('same', FREE, 1.25, 0.6)).toEqual({ zoom: 1.25, fit: FREE })
  expect(zoomForLoadedPdf('new', OPENED, 0.62, 1.61)).toEqual(openedZoom(0.62, 1.61))
  expect(zoomForLoadedPdf('new', FREE, 1.5, 0.62)).toEqual({ zoom: 0.62, fit: OPENED })
})
