import { expect, test } from 'vitest'
import { changesOutsideContent, followContent, UNMEASURED } from '../../src/core/steadyScroll'

test('the first measurement only remembers where the content starts', () => {
  expect(followContent(UNMEASURED, 130)).toEqual({ origin: { kind: 'measured', top: 130 }, scrollBy: 0 })
})

test('a bar that pushes the content down is taken along by the scroll, so the reading point stays', () => {
  // Docking: the strip adds 74 px above the content.
  expect(followContent({ kind: 'measured', top: 130 }, 204)).toEqual({ origin: { kind: 'measured', top: 204 }, scrollBy: 74 })
  // Undocking gives the room back.
  expect(followContent({ kind: 'measured', top: 204 }, 130)).toEqual({ origin: { kind: 'measured', top: 130 }, scrollBy: -74 })
})

test('sub-pixel noise does not scroll', () => {
  expect(followContent({ kind: 'measured', top: 130 }, 130.3)).toEqual({ origin: { kind: 'measured', top: 130 }, scrollBy: 0 })
})

test('the same origin seen twice scrolls once: the change is followed right after the commit, the resize observer later finds nothing to do', () => {
  const docked = followContent({ kind: 'measured', top: 128 }, 178)
  expect(docked.scrollBy).toBe(50)
  expect(followContent(docked.origin, 178)).toEqual({ origin: docked.origin, scrollBy: 0 })
})

test('only changes outside the scrolled content can move where it starts', () => {
  const inside = (target: string) => target.startsWith('page')
  expect(changesOutsideContent(['page-1', 'page-1-shape'], inside)).toBe(false)
  expect(changesOutsideContent(['page-1', 'dock-strip'], inside)).toBe(true)
  expect(changesOutsideContent([], inside)).toBe(false)
})
