import { expect, test } from 'vitest'
import { BAR_HOME, barKeyTarget, boundBar, homeBar, homeLayout } from '../../src/core/barPosition'

const space = { width: 500, height: 400 }, bar = { width: 100, height: 50 }

test('the bar stays inside the workspace with a margin', () => {
  expect(boundBar({ x: -50, y: 900 }, space, bar)).toEqual({ x: 8, y: 342 })
  expect(boundBar({ x: 900, y: -5 }, space, bar)).toEqual({ x: 392, y: 8 })
  expect(boundBar({ x: 30, y: 40 }, space, bar)).toEqual({ x: 30, y: 40 })
})

test('in a space too small for it the grip stays reachable', () => {
  expect(boundBar({ x: 90, y: 90 }, { width: 50, height: 20 }, bar)).toEqual({ x: 8, y: 8 })
})

test('the grip keys move, jump home, and ignore everything else', () => {
  const from = { x: 100, y: 100 }
  expect(barKeyTarget({ key: 'ArrowRight', shiftKey: false }, from)).toEqual({ x: 110, y: 100 })
  expect(barKeyTarget({ key: 'ArrowUp', shiftKey: true }, from)).toEqual({ x: 100, y: 60 })
  expect(barKeyTarget({ key: 'Home', shiftKey: false }, from)).toBe(BAR_HOME)
  expect(barKeyTarget({ key: 'a', shiftKey: false }, from)).toBeNull()
})

test('until moved the bar starts beside the page, docks at the bottom on phones, else in the corner', () => {
  const wide = { width: 1288, height: 800 }
  expect(homeBar(wide, { width: 260, height: 160 }, { left: 346, right: 941 })).toEqual({ x: 70, y: 16 })
  expect(homeBar(wide, { width: 260, height: 160 }, { left: 20, right: 600 })).toEqual({ x: 616, y: 16 })
  expect(homeBar({ width: 616, height: 700 }, { width: 260, height: 160 }, { left: 16, right: 600 })).toEqual({ x: 8, y: 532 })
  // The drawing bar docks at the top instead: the lower third of a page is where one signs.
  expect(homeBar({ width: 616, height: 700 }, { width: 260, height: 160 }, { left: 16, right: 600 }, 'top')).toEqual({ x: 8, y: 8 })
  expect(homeLayout({ width: 390, height: 600 }, { width: 254, height: 160 }, 112, { left: 8, right: 382 }, 'top')).toEqual({ position: { x: 8, y: 8 }, compact: false })
  expect(homeBar({ width: 900, height: 700 }, { width: 400, height: 160 }, { left: 150, right: 750 })).toEqual(BAR_HOME)
  expect(homeBar({ width: 900, height: 700 }, { width: 400, height: 160 }, null)).toEqual(BAR_HOME)
})

test('too wide for the strip beside the page: a narrow column there instead of over the page', () => {
  const space = { width: 992, height: 800 }, page = { left: 190, right: 802 }
  expect(homeLayout(space, { width: 254, height: 160 }, 120, page)).toEqual({ position: { x: 54, y: 16 }, compact: true })
  expect(homeLayout(space, { width: 150, height: 160 }, 120, page)).toEqual({ position: { x: 24, y: 16 }, compact: false })
  expect(homeLayout(space, { width: 254, height: 160 }, null, page)).toEqual({ position: BAR_HOME, compact: false })
  expect(homeLayout(space, { width: 254, height: 160 }, 120, { left: 60, right: 932 })).toEqual({ position: BAR_HOME, compact: false })
  expect(homeLayout({ width: 600, height: 700 }, { width: 254, height: 160 }, 120, { left: 150, right: 450 }).compact).toBe(false)
})
