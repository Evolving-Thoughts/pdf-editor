import { expect, test } from 'vitest'
import { BAR_HOME, barKeyTarget, boundBar, homeLayout, homePosition, listPlace } from '../../src/core/barPosition'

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

const forms = (wide: number, compact: number | null = null, dockWhenCrowded = false) => ({ wide, compact, dockWhenCrowded })

test('until moved the bar starts beside the page, docks at the top on narrow workspaces, else in the corner', () => {
  const wide = { width: 1288, height: 800 }
  expect(homeLayout(wide, forms(260), { left: 346, right: 941 })).toEqual({ kind: 'beside', position: { x: 70, y: 16 }, compact: false })
  expect(homeLayout(wide, forms(260), { left: 20, right: 600 })).toEqual({ kind: 'beside', position: { x: 616, y: 16 }, compact: false })
  // Phones (and a narrow workspace beside an open panel): a strip at the top, the page starts below it.
  expect(homeLayout({ width: 616, height: 700 }, forms(260), { left: 16, right: 600 })).toEqual({ kind: 'docked' })
  expect(homeLayout({ width: 390, height: 600 }, forms(254, 112), { left: 8, right: 382 })).toEqual({ kind: 'docked' })
  expect(homeLayout({ width: 900, height: 700 }, forms(400), { left: 150, right: 750 })).toEqual({ kind: 'corner', position: BAR_HOME })
  expect(homeLayout({ width: 900, height: 700 }, forms(400), null)).toEqual({ kind: 'corner', position: BAR_HOME })
})

test('a bar that prefers its column takes it beside the page whenever it fits, with or without a panel (T26.13)', () => {
  const column = { ...forms(254, 112, true), prefer: 'compact' as const }
  // 1440 without panel: room for the wide form, still the column, as at 1440 with the panel.
  expect(homeLayout({ width: 1288, height: 800 }, column, { left: 346, right: 941 })).toEqual({ kind: 'beside', position: { x: 218, y: 16 }, compact: true })
  expect(homeLayout({ width: 992, height: 800 }, column, { left: 190, right: 802 })).toEqual({ kind: 'beside', position: { x: 62, y: 16 }, compact: true })
  // Without room for the column it docks, as before.
  expect(homeLayout({ width: 992, height: 800 }, column, { left: 60, right: 932 })).toEqual({ kind: 'docked' })
})

test('too wide for the strip beside the page: a narrow column there instead of over the page', () => {
  const space = { width: 992, height: 800 }, page = { left: 190, right: 802 }
  expect(homeLayout(space, forms(254, 120), page)).toEqual({ kind: 'beside', position: { x: 54, y: 16 }, compact: true })
  expect(homeLayout(space, forms(150, 120), page)).toEqual({ kind: 'beside', position: { x: 24, y: 16 }, compact: false })
  expect(homeLayout(space, forms(254), page)).toEqual({ kind: 'corner', position: BAR_HOME })
  expect(homeLayout(space, forms(254, 120), { left: 60, right: 932 })).toEqual({ kind: 'corner', position: BAR_HOME })
  expect(homeLayout({ width: 600, height: 700 }, forms(254, 120), { left: 150, right: 450 })).toEqual({ kind: 'docked' })
})

test('a bar that must keep off the page start docks at the top when not even its column fits beside the page', () => {
  // 1280 px with the panel open: 118 px beside the page, the column needs 136.
  const crowded = { width: 830, height: 760 }, page = { left: 118, right: 713 }
  expect(homeLayout(crowded, forms(254, 112, true), page)).toEqual({ kind: 'docked' })
  expect(homeLayout(crowded, forms(254, 112, false), page)).toEqual({ kind: 'corner', position: BAR_HOME })
  // Room for the column: it stays beside the page.
  expect(homeLayout({ width: 992, height: 760 }, forms(254, 112, true), { left: 198, right: 793 }).kind).toBe('beside')
  // No page laid out yet: nothing to keep off.
  expect(homeLayout(crowded, forms(254, 112, true), null)).toEqual({ kind: 'corner', position: BAR_HOME })
})

test('every home has a place to start from', () => {
  expect(homePosition({ kind: 'docked' })).toEqual({ x: 8, y: 8 })
  expect(homePosition({ kind: 'corner', position: BAR_HOME })).toBe(BAR_HOME)
  expect(homePosition({ kind: 'beside', position: { x: 54, y: 16 }, compact: true })).toEqual({ x: 54, y: 16 })
})

// „Ausrichten und verteilen“ at a group (desktop): the list opens on the side of the bar away from the group, where it fits.
const area = { left: 0, top: 60, right: 1200, bottom: 900 }
const list = { width: 250, height: 160 }
const group = (top: number, bottom: number) => ({ left: 400, top, right: 600, bottom })
const trigger = { left: 480, right: 516 }
test('a list at a bar above its group opens upwards when it fits', () => {
  expect(listPlace({ top: 300, bottom: 340 }, trigger, group(346, 700), list, area)).toEqual({ side: 'top', shift: null })
})
test('a list at a bar below its group opens downwards', () => {
  expect(listPlace({ top: 600, bottom: 640 }, trigger, group(300, 594), list, area)).toEqual({ side: 'bottom', shift: null })
})
test('without room on the far side it opens towards the group, but next to it', () => {
  // Under the trigger it would span 266–516 over the group (400–600): it moves to the nearer free side, here the left (394 − 250).
  expect(listPlace({ top: 100, bottom: 140 }, trigger, group(146, 500), list, area)).toEqual({ side: 'bottom', shift: 394 - 266 - 250 })
  expect(listPlace({ top: 800, bottom: 840 }, { left: 560, right: 596 }, group(300, 794), list, area)).toEqual({ side: 'top', shift: 144 - 346 })
})
test('next to the group only where the list stays inside the area', () => {
  expect(listPlace({ top: 100, bottom: 140 }, trigger, group(146, 500), list, { ...area, left: 200, right: 700 })).toEqual({ side: 'bottom', shift: null })
})
test('with room on neither side it takes the larger one', () => {
  expect(listPlace({ top: 200, bottom: 240 }, trigger, group(246, 500), { width: 250, height: 900 }, area).side).toBe('bottom')
})
