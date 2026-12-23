import { describe, expect, test } from 'vitest'
import { crowdedActions } from '../../src/core/formFields/crowded'

const field = (id: string, left: number, top: number, width = 100, height = 12) => ({ id, rect: { left, top, right: left + width, bottom: top + height } })

describe('✓ and ✕ of suggested fields on touch', () => {
  test('fields with room around them keep their buttons', () => {
    expect(crowdedActions([field('a', 50, 100), field('b', 50, 200), field('c', 300, 100)], 1).size).toBe(0)
  })
  test('neighbours whose buttons would lie over each other hide them, others keep theirs', () => {
    expect(crowdedActions([field('a', 50, 100), field('b', 50, 116), field('c', 50, 300)], 1)).toEqual(new Set(['a', 'b']))
  })
  test('buttons that would cover the next field hide too', () => {
    expect(crowdedActions([field('a', 50, 100), field('b', 160, 100)], 1)).toEqual(new Set(['a']))
  })
  test('zooming in makes room again', () => {
    const rows = [field('a', 50, 100), field('b', 50, 122)]
    expect(crowdedActions(rows, 1).size).toBe(2)
    expect(crowdedActions(rows, 2).size).toBe(0)
  })
})
