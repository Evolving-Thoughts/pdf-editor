import { expect, test } from 'vitest'
import { setLocale } from '../../src/i18n'
import { onDevice, onDeviceWords, saveStatus } from '../../src/ui/saveStatus'

test('a save held back by pages that could not be built says so honestly, before anything else (T35)', () => {
  const line = saveStatus({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: false }, time: '10:42', heldForPages: true })
  expect(line).toMatchObject({ text: null, problem: 'Nicht gespeichert – die Seiten müssen erst neu aufgebaut werden.', brief: null, at: null })
  setLocale('en')
  try {
    expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: null, heldForPages: true }).problem).toBe('Not saved – the pages have to be rebuilt first.')
  } finally { setLocale('de') }
})

test('a failed automatic save reads as not saved instead of the old time', () => {
  const line = saveStatus({ manual: null, auto: { kind: 'failed', draftId: 'a' }, time: '10:42' })
  expect(line.problem).toMatch(/^Nicht gespeichert – /)
  expect(line.text).toBeNull()
})

test('after a failure the next save says so', () => {
  expect(saveStatus({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: true }, time: '10:44' }))
    .toEqual({ text: 'Wieder gespeichert · 10:44 · nur auf diesem Gerät', quiet: false, problem: null, icon: 'check', brief: 'Gespeichert', at: '10:44' })
})

test('plain automatic saving stays quiet', () => {
  expect(saveStatus({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: false }, time: '10:42' }))
    .toEqual({ text: 'Automatisch gespeichert · 10:42 · nur auf diesem Gerät', quiet: true, problem: null, icon: 'device', brief: 'Gespeichert', at: '10:42' })
  expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: null }).text).toBe('Automatisches Speichern ist aktiv · nur auf diesem Gerät')
})

test('a save the user asked for speaks first', () => {
  expect(saveStatus({ manual: 'failed', auto: { kind: 'failed', draftId: 'a' }, time: null }).problem)
    .toBe('Konnte nicht gespeichert werden. Bitte erneut versuchen.')
  expect(saveStatus({ manual: 'saving', auto: { kind: 'failed', draftId: 'a' }, time: null }).text).toBe('Wird gespeichert …')
  expect(saveStatus({ manual: 'saved', auto: { kind: 'idle' }, time: '10:42' }).text).toBe('Gespeichert · 10:42 · nur auf diesem Gerät')
})

test('without a change since opening the line does not claim a save', () => {
  expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: '10:42' }).text).toBe('Automatisches Speichern ist aktiv · nur auf diesem Gerät')
})

test('phones say it short and whole: a word before „nur auf diesem Gerät“, the time only for „Details“ (T27.4)', () => {
  const brief = (input: Parameters<typeof saveStatus>[0]) => { const line = saveStatus(input); return [line.brief, line.at] }
  expect(brief({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: false }, time: '10:42' })).toEqual(['Gespeichert', '10:42'])
  expect(brief({ manual: 'saved', auto: { kind: 'idle' }, time: '10:42' })).toEqual(['Gespeichert', '10:42'])
  expect(brief({ manual: 'saving', auto: { kind: 'idle' }, time: '10:42' })).toEqual(['Speichert …', null])
  // T28.6: before the first change a state, not a command („Speichern an“ read like one); short enough for 384 px.
  expect(brief({ manual: null, auto: { kind: 'idle' }, time: '10:42' })).toEqual(['Unverändert', null])
  expect(brief({ manual: null, auto: { kind: 'failed', draftId: 'a' }, time: '10:42' })).toEqual([null, null])
  expect(onDevice()).toBe(` · ${onDeviceWords()}`)
})

test('in English the line keeps its shape and still ends with where the draft lies', () => {
  setLocale('en')
  try {
    expect(saveStatus({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: false }, time: '10:42' }).text).toBe('Saved automatically · 10:42 · only on this device')
    expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: null }).text?.endsWith(onDevice())).toBe(true)
  } finally {
    setLocale('de')
  }
})

test('without an open vault the line says that nothing is saved, as a state and not as an alert (T39.1)', () => {
  const none = saveStatus({ manual: null, auto: { kind: 'idle' }, time: null, vault: 'none', edited: true })
  expect(none).toMatchObject({ text: 'Nicht gespeichert – beim Schließen gehen die Änderungen verloren', problem: null, brief: 'Nicht gespeichert', unsaved: true, at: null })
  // Only opened: nothing to lose, so nothing about saving or a vault.
  expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: null, vault: 'none' })).toMatchObject({ text: 'Unverändert', brief: 'Unverändert', problem: null })
  expect(saveStatus({ manual: 'saved', auto: { kind: 'idle' }, time: '10:42', vault: 'locked' }).text).toBe('Nicht gespeichert – der Tresor ist gesperrt')
})

test('a reopened draft with edits is not called unchanged on phones, before anything was saved in this visit', () => {
  expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: '10:42', edited: true }).brief).toBe('Bearbeitet')
  expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: null, edited: false }).brief).toBe('Unverändert')
  setLocale('en')
  try { expect(saveStatus({ manual: null, auto: { kind: 'idle' }, time: null, edited: true }).brief).toBe('Edited') } finally { setLocale('de') }
})

test('typed or changed but not written yet: the line does not name the time of an older save (Claude 1)', () => {
  const line = saveStatus({ manual: null, auto: { kind: 'saved', draftId: 'a', recovered: false }, time: '10:42', pending: true })
  expect(line.text).toBe('Automatisches Speichern ist aktiv · nur auf diesem Gerät')
  expect(line.at).toBeNull()
})

test('a newer pending or failed automatic save speaks before an older manual „Gespeichert“ (Codex 8)', () => {
  expect(saveStatus({ manual: 'saved', auto: { kind: 'failed', draftId: 'a' }, time: '10:42' }).problem).toMatch(/^Nicht gespeichert – /)
  expect(saveStatus({ manual: 'saved', auto: { kind: 'saved', draftId: 'a', recovered: false }, time: '10:42', pending: true }).at).toBeNull()
})

test('a full storage says so, whoever asked for the save, and offers the list instead of trying again', () => {
  const auto = { kind: 'failed', draftId: 'a', full: true } as const
  for (const manual of [null, 'failed'] as const) {
    const line = saveStatus({ manual, auto, time: '10:42' })
    expect(line.problem).toMatch(/^Nicht gespeichert – Speicher voll/)
    expect(line.full).toBe(true)
  }
  expect(saveStatus({ manual: 'saving', auto, time: '10:42' }).problem).toBeNull()
  expect(saveStatus({ manual: 'failed', auto: { kind: 'failed', draftId: 'a' }, time: null }).full).toBeUndefined()
  setLocale('en')
  try { expect(saveStatus({ manual: null, auto, time: null }).problem).toMatch(/^Not saved – storage full/) } finally { setLocale('de') }
})

test('text in a field no save covers: the line does not say „Gespeichert“, a failure or a running save still speaks first', () => {
  const saved = { kind: 'saved', draftId: 'a', recovered: false } as const
  for (const manual of [null, 'saved'] as const) {
    const line = saveStatus({ manual, auto: saved, time: '10:42', loose: true })
    expect(line).toMatchObject({ problem: null, quiet: true, brief: 'Nicht gespeichert', at: null, icon: 'device' })
    expect(line.text).toMatch(/^Noch nicht gespeichert – /)
  }
  expect(saveStatus({ manual: 'saving', auto: saved, time: null, loose: true }).text).toMatch(/^Wird gespeichert/)
  expect(saveStatus({ manual: null, auto: { kind: 'failed', draftId: 'a' }, time: null, loose: true }).problem).not.toBeNull()
})
