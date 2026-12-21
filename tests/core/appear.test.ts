import { expect, test } from 'vitest'
import { Appearances, appearFrames, APPEAR_RISE } from '../../src/core/appear'

test('a new state fades in with a short rise, with reduced motion only fades (DESIGN.md Bewegung)', () => {
  expect(appearFrames('rise')).toEqual([{ opacity: 0, transform: `translateY(${APPEAR_RISE}px)` }, { opacity: 1, transform: 'none' }])
  expect(appearFrames('fade')).toEqual([{ opacity: 0 }, { opacity: 1 }])
  expect(appearFrames('fade').some(frame => 'transform' in frame)).toBe(false)
})

test('a state comes in once: drawn again it stays, only a new one comes in', () => {
  const seen = new Appearances(), passed = { pageId: 'p1', ident: 'a' }
  expect(seen.first(passed)).toBe(true)
  expect(seen.first(passed)).toBe(false)
  // The same paragraph passing again is a new state.
  expect(seen.first({ ...passed })).toBe(true)
})
