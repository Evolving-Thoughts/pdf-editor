import { expect, test } from 'vitest'
import { checkOf, identityParts, isCurrent, nextQueued, NO_CHECKS, paragraphIdentity, paragraphStep } from '../../src/core/sourceText/paragraphFlow'
import type { CheckEvent, Checks } from '../../src/core/sourceText/paragraphFlow'

const run = (...events: CheckEvent[]) => events.reduce<Checks>(paragraphStep, NO_CHECKS)

test('leaving a paragraph that fits queues its check; the check result is taken over and the draft ends', () => {
  let s = run({ type: 'edit', key: 'a' }, { type: 'leave', key: 'a', text: 'Neu' })
  expect(checkOf(s, 'a')).toEqual({ kind: 'queued', text: 'Neu', way: { kind: 'plain' } })
  s = paragraphStep(s, { type: 'start', key: 'a' })
  const check = checkOf(s, 'a')
  expect(check).toMatchObject({ kind: 'checking', text: 'Neu' })
  const token = check.kind === 'checking' ? check.run : -1
  expect(isCurrent(s, 'a', token, 'Neu')).toBe(true)
  s = paragraphStep(s, { type: 'passed', key: 'a', run: token })
  expect(checkOf(s, 'a')).toEqual({ kind: 'draft' })
  expect(s.items.a).toBeUndefined()
})

test('leaving a paragraph that does not fit keeps it as an open draft with the reason', () => {
  const s = run({ type: 'edit', key: 'a' }, { type: 'leave', key: 'a', text: 'Zu lang', problem: 'Kein Platz.' })
  expect(checkOf(s, 'a')).toEqual({ kind: 'open', text: 'Zu lang', reason: 'Kein Platz.' })
  expect(nextQueued(s)).toBeUndefined()
})

test('typing again during a check makes its result stale', () => {
  let s = run({ type: 'leave', key: 'a', text: 'Eins' }, { type: 'start', key: 'a' })
  const token = (checkOf(s, 'a') as { run: number }).run
  s = paragraphStep(s, { type: 'edit', key: 'a' })
  expect(isCurrent(s, 'a', token, 'Eins')).toBe(false)
  s = paragraphStep(s, { type: 'passed', key: 'a', run: token })
  expect(checkOf(s, 'a')).toEqual({ kind: 'draft' })
  s = paragraphStep(s, { type: 'refused', key: 'a', run: token, reason: 'alt' })
  expect(checkOf(s, 'a')).toEqual({ kind: 'draft' })
})

test('a result for older text or an older run is not current', () => {
  const s = run({ type: 'leave', key: 'a', text: 'Eins' }, { type: 'start', key: 'a' }, { type: 'leave', key: 'a', text: 'Zwei' }, { type: 'start', key: 'a' })
  const token = (checkOf(s, 'a') as { run: number }).run
  expect(isCurrent(s, 'a', token, 'Eins')).toBe(false)
  expect(isCurrent(s, 'a', token - 1, 'Zwei')).toBe(false)
  expect(isCurrent(s, 'a', token, 'Zwei')).toBe(true)
})

test('a refused check stays open with the worker reason', () => {
  let s = run({ type: 'leave', key: 'a', text: 'Eins' }, { type: 'start', key: 'a' })
  s = paragraphStep(s, { type: 'refused', key: 'a', run: (checkOf(s, 'a') as { run: number }).run, reason: 'Zeichen fehlt.' })
  expect(checkOf(s, 'a')).toEqual({ kind: 'open', text: 'Eins', reason: 'Zeichen fehlt.' })
})

test('a result for a page that changed meanwhile is checked again', () => {
  let s = run({ type: 'leave', key: 'a', text: 'Eins', }, { type: 'start', key: 'a' })
  s = paragraphStep(s, { type: 'stale', key: 'a', run: (checkOf(s, 'a') as { run: number }).run })
  expect(checkOf(s, 'a')).toMatchObject({ kind: 'queued', text: 'Eins' })
})

test('checks run one at a time in the order paragraphs were left; a chosen way travels with the check', () => {
  let s = run({ type: 'leave', key: 'a', text: 'A' }, { type: 'choose', key: 'b', text: 'B', way: { kind: 'tighten', percent: 2 } })
  expect(nextQueued(s)).toBe('a')
  s = paragraphStep(s, { type: 'start', key: 'a' })
  expect(nextQueued(s)).toBeUndefined()
  s = paragraphStep(s, { type: 'passed', key: 'a', run: (checkOf(s, 'a') as { run: number }).run })
  expect(nextQueued(s)).toBe('b')
  expect(checkOf(s, 'b')).toMatchObject({ way: { kind: 'tighten', percent: 2 } })
})

test('discarding and moving keys', () => {
  let s = run({ type: 'leave', key: 'a', text: 'A', problem: 'x' }, { type: 'rename', from: 'a', to: 'a2' })
  expect(checkOf(s, 'a2')).toMatchObject({ kind: 'open' })
  s = paragraphStep(s, { type: 'discard', key: 'a2' })
  expect(s.items).toEqual({})
})

test('a paragraph is known by its original text and where its first line starts', () => {
  const id = paragraphIdentity('Die Miete', 50.004, 699.996)
  expect(id).toBe(paragraphIdentity('Die Miete', 50, 700))
  expect(identityParts(id)).toEqual({ text: 'Die Miete', left: 50, baseline: 700 })
  expect(paragraphIdentity('Die Miete', 50, 685)).not.toBe(id)
})
