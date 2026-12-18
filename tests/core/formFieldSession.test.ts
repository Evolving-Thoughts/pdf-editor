import { describe, expect, test } from 'vitest'
import { FieldSuggestions } from '../../src/core/formFields/suggestionSession'
import { fieldFromSuggestion } from '../../src/core/formFields/fields'
import type { Suggestion } from '../../src/core/formFields/detect'

const s = (id: string, top: number): Suggestion => ({ id, field: 'text', name: id, label: id, source: 'line', rect: { left: 100, right: 300, top, bottom: top + 16 } })

/** A search that answers when told to. */
function deferred() {
  const calls: { pageId: string; signal: AbortSignal; resolve: (value: Suggestion[]) => void; reject: (e: unknown) => void }[] = []
  const find = (pageId: string, signal: AbortSignal) => new Promise<Suggestion[]>((resolve, reject) => calls.push({ pageId, signal, resolve, reject }))
  return { calls, find }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('T39.4: the suggestion session', () => {
  test('a page is searched once per state; a changed page is searched again and the old answer is dropped', async () => {
    const { calls, find } = deferred(), session = new FieldSuggestions(find)
    session.search('p1', 'v1'); session.search('p1', 'v1')
    expect(calls).toHaveLength(1)
    expect(session.page('p1')).toMatchObject({ kind: 'searching', key: 'v1' })
    session.search('p1', 'v2')
    expect(calls).toHaveLength(2)
    expect(calls[0].signal.aborted).toBe(true)
    calls[0].resolve([s('old', 100)])
    calls[1].resolve([s('new', 100)])
    await settle()
    expect(session.shown('p1').map(x => x.id)).toEqual(['new'])
    expect(session.page('p1')).toMatchObject({ kind: 'ready', key: 'v2', found: 1 })
  })

  test('take, take all and put aside; what was put aside does not come back with the next search', async () => {
    const { calls, find } = deferred(), session = new FieldSuggestions(find)
    session.search('p1', 'v1')
    calls[0].resolve([s('a', 100), s('b', 200), s('c', 300)])
    await settle()
    expect(session.take('p1', 'a', { left: 0, top: 0, right: 10, bottom: 10 })?.rect).toEqual({ left: 0, top: 0, right: 10, bottom: 10 })
    expect(session.take('p1', 'a')).toBeNull()
    session.dismiss('p1', ['b'])
    expect(session.shown('p1').map(x => x.id)).toEqual(['c'])
    session.search('p1', 'v2')
    calls[1].resolve([s('b2', 200), s('c2', 300)])
    await settle()
    expect(session.shown('p1').map(x => x.id)).toEqual(['c2'])
    expect(session.takeAll('p1').map(x => x.id)).toEqual(['c2'])
    expect(session.shown('p1')).toEqual([])
  })

  test('another document: running searches end and their late answers are dropped', async () => {
    const { calls, find } = deferred(), session = new FieldSuggestions(find)
    session.search('p1', 'v1')
    session.reset()
    expect(calls[0].signal.aborted).toBe(true)
    calls[0].resolve([s('late', 100)])
    await settle()
    expect(session.page('p1')).toBeUndefined()
  })

  test('fields refused (a signed file came in): every suggestion goes, nothing can be taken; put aside stays put aside (Gemini review 3)', async () => {
    const { calls, find } = deferred(), session = new FieldSuggestions(find)
    session.search('p1', 'v1')
    calls[0].resolve([s('a', 100), s('b', 200)])
    await settle()
    session.dismiss('p1', ['b'])
    session.search('p2', 'v1')
    session.drop()
    expect(calls[1].signal.aborted).toBe(true)
    expect(session.shown('p1')).toEqual([])
    expect(session.takeAll('p1')).toEqual([])
    session.search('p1', 'v1')
    calls[2].resolve([s('a', 100), s('b', 200)])
    await settle()
    expect(session.shown('p1').map(x => x.id)).toEqual(['a'])
  })

  test('a failed search says so and is tried again only for a new state', async () => {
    const { calls, find } = deferred(), session = new FieldSuggestions(find)
    session.search('p1', 'v1')
    calls[0].reject(new Error('unreadable'))
    await settle()
    expect(session.page('p1')).toEqual({ kind: 'failed', key: 'v1' })
    session.search('p1', 'v1')
    expect(calls).toHaveLength(1)
  })

  test('a suggestion becomes a field where it was seen (page points, y up), with what was typed', () => {
    const field = fieldFromSuggestion({ ...s('Name', 114), name: 'Name' }, 'p1', 842, 'A')
    expect(field).toMatchObject({ kind: 'field', field: 'text', pageId: 'p1', x: 100, y: 842 - 130, width: 200, height: 16, name: 'Name', value: 'A' })
  })
})
