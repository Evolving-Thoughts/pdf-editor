import { expect, test } from 'vitest'
import { followContent, UNMEASURED } from '../../src/core/steadyScroll'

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
