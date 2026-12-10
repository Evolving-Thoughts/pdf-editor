import { expect, test, vi } from 'vitest'
import { TypedText } from '../../src/core/typedText'

test('typing is told to listeners, and ending it removes the text again', () => {
  const typed = new TypedText(), heard = vi.fn()
  typed.subscribe(heard)
  const empty = typed.current
  typed.set('t1', 'Ma')
  typed.set('t1', 'Ma')
  expect(heard).toHaveBeenCalledTimes(1)
  expect(typed.current.get('t1')).toBe('Ma')
  expect(empty.size).toBe(0)
  typed.clear('t1')
  typed.clear('t1')
  expect(heard).toHaveBeenCalledTimes(2)
  expect(typed.current.size).toBe(0)
})

test('committing everything typed runs each view\'s commit once and empties the list (T34.2)', () => {
  const typed = new TypedText(), commits: string[] = []
  typed.set('t1', 'Ma', () => commits.push('t1'))
  typed.set('t2', 'Lu', () => commits.push('t2'))
  typed.set('t1', 'Max')
  typed.commitAll()
  typed.commitAll()
  expect(commits).toEqual(['t1', 't2'])
  expect(typed.current.size).toBe(0)
})
