import { expect, test } from 'vitest'
import { clearOfList } from '../../src/core/barPosition'

// The free room between the head (56) and the list opened above the group bar (top at 520).
const room = { top: 64, bottom: 512 }
const scroll = { top: 300, max: 2000 }

test('chosen ones under the list move up until their bottom stands just above it (T28.6)', () => {
  expect(clearOfList({ top: 400, bottom: 640 }, room, scroll)).toBe(128)
})

test('chosen ones already in the free room stay where they are', () => {
  expect(clearOfList({ top: 100, bottom: 500 }, room, scroll)).toBe(0)
})

test('chosen ones under the head move down into the room', () => {
  expect(clearOfList({ top: 20, bottom: 200 }, room, scroll)).toBe(-44)
})

test('taller than the room: their top stands under the head, as much as fits shows', () => {
  expect(clearOfList({ top: 300, bottom: 900 }, room, scroll)).toBe(236)
})

test('never further than the page can scroll', () => {
  expect(clearOfList({ top: 400, bottom: 640 }, room, { top: 1950, max: 2000 })).toBe(50)
  expect(clearOfList({ top: 20, bottom: 200 }, room, { top: 10, max: 2000 })).toBe(-10)
})
