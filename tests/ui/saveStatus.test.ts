import { expect, test } from 'vitest'
import { saveStatus } from '../../src/ui/saveStatus'

test('a failed automatic save reads as not saved instead of the old time', () => {
  const line = saveStatus({ manual: null, auto: { kind: 'failed', draftId: 'a' }, time: '10:42' })
  expect(line.problem).toMatch(/^Nicht gespeichert – /)
  expect(line.text).toBeNull()
})

test('after a failure the next save says so', () => {
  expect(saveStatus({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: true }, time: '10:44' }))
    .toEqual({ text: 'Wieder gespeichert · 10:44 · nur auf diesem Gerät', quiet: false, problem: null, icon: 'check' })
})

test('plain automatic saving stays quiet', () => {
  expect(saveStatus({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: false }, time: '10:42' }))
    .toEqual({ text: 'Automatisch gespeichert · 10:42 · nur auf diesem Gerät', quiet: true, problem: null, icon: 'device' })
  expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: null }).text).toBe('Automatisches Speichern ist aktiv · nur auf diesem Gerät')
})

test('a save the user asked for speaks first', () => {
  expect(saveStatus({ manual: 'error', auto: { kind: 'failed', draftId: 'a' }, time: null }).problem)
    .toBe('Der Entwurf konnte nicht gespeichert werden. Bitte erneut versuchen.')
  expect(saveStatus({ manual: 'saving', auto: { kind: 'failed', draftId: 'a' }, time: null }).text).toBe('Entwurf wird gespeichert …')
  expect(saveStatus({ manual: 'saved', auto: { kind: 'idle' }, time: '10:42' }).text).toBe('Entwurf gespeichert · 10:42 · nur auf diesem Gerät')
})

test('without a change since opening the line does not claim a save', () => {
  expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: '10:42' }).text).toBe('Automatisches Speichern ist aktiv · nur auf diesem Gerät')
})
