import { expect, test } from 'vitest'
import { FREE, OPENED, WIDTH, openedZoom, zoomAfterResize } from '../../src/core/zoomFit'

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
