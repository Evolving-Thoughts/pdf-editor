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

test('the state with what is typed: each text in its own part, nothing else touched, no command (Claude 1)', () => {
  const typed = new TypedText()
  const state = { overlays: [
    { id: 'b', pageId: 'p', x: 1, y: 1, text: 'alt', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false },
    { id: 'c', pageId: 'p', x: 1, y: 1, note: 'alte Notiz' },
  ] } as never as import('../../src/core/model').EditorState
  expect(typed.apply(state)).toBe(state)
  typed.set('b', 'neu', () => undefined, 'text')
  typed.set('c', 'neue Notiz', () => undefined, 'note')
  typed.set('c', 'neue Notiz!')
  const applied = typed.apply(state)
  expect(applied.overlays).toMatchObject([{ id: 'b', text: 'neu' }, { id: 'c', note: 'neue Notiz!' }])
  expect(applied.overlays[1]).not.toHaveProperty('text')
  expect(state.overlays).toMatchObject([{ text: 'alt' }, { note: 'alte Notiz' }])
})
