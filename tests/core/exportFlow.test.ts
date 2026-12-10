import { expect, test } from 'vitest'
import { msg, say } from '../../src/i18n'
import { exportStep, mayStart, START, working, type ExportStep } from '../../src/core/exportFlow'

const result = { name: 'a.pdf', original: new Uint8Array(10) }

test('a failed preparation goes back to the settings with its reason and offers the plain export; a changed setting clears both', () => {
  let step: ExportStep = exportStep(START, { type: 'prepare' })
  expect(step).toEqual({ kind: 'preparing', progress: msg('export.preparing'), share: null })
  expect(say(msg('export.preparing'))).toBe('PDF wird vorbereitet …')
  step = exportStep(step, { type: 'fail', problem: 'Zu groß' })
  expect(step).toEqual({ kind: 'settings', problem: 'Zu groß', fallback: true })
  expect(exportStep(step, { type: 'edit' })).toEqual(START)
})

test('a failed download returns to the prepared file, not to the settings; without one it returns to the settings', () => {
  const prepared = exportStep({ kind: 'preparing', progress: '', share: null }, { type: 'ready', result })
  expect(prepared).toEqual({ kind: 'prepared', result, problem: null })
  const saving = exportStep(prepared, { type: 'save', progress: 'PDF wird gespeichert …' })
  expect(saving).toEqual({ kind: 'saving', from: result, progress: 'PDF wird gespeichert …' })
  expect(exportStep(saving, { type: 'fail', problem: 'Abgelehnt' })).toEqual({ kind: 'prepared', result, problem: 'Abgelehnt' })
  const direct = exportStep({ kind: 'preparing', progress: '', share: null }, { type: 'save', progress: 'PDF wird verschlüsselt …' })
  expect(direct).toEqual({ kind: 'saving', from: null, progress: 'PDF wird verschlüsselt …' })
  expect(exportStep(direct, { type: 'fail', problem: 'Abgelehnt' })).toEqual({ kind: 'settings', problem: 'Abgelehnt', fallback: false })
})

test('while working, nothing else starts and late progress is ignored; a refused start only says why', () => {
  const saving: ExportStep = { kind: 'saving', from: null, progress: 'x' }
  expect(exportStep(saving, { type: 'prepare' })).toBe(saving)
  expect(exportStep(saving, { type: 'progress', progress: 'Bilder', share: 0.5 })).toBe(saving)
  expect(exportStep(saving, { type: 'save', progress: 'y' })).toBe(saving)
  expect(exportStep(START, { type: 'refuse', problem: 'Bitte ein Export-Passwort eingeben.' })).toEqual({ kind: 'settings', problem: 'Bitte ein Export-Passwort eingeben.', fallback: false })
  const prepared: ExportStep = { kind: 'prepared', result, problem: null }
  expect(exportStep(prepared, { type: 'refuse', problem: 'Die Passwörter stimmen nicht überein.' })).toEqual({ ...prepared, problem: 'Die Passwörter stimmen nicht überein.' })
  expect(exportStep(prepared, { type: 'back' })).toEqual(START)
})

test('a finished download ends in „done“ with the file name; nothing else moves it, and only a download gets there', () => {
  const saving: ExportStep = { kind: 'saving', from: result, progress: 'PDF wird gespeichert …' }
  const done = exportStep(saving, { type: 'saved', name: 'a.pdf' })
  expect(done).toEqual({ kind: 'done', name: 'a.pdf' })
  for (const event of [{ type: 'prepare' }, { type: 'fail', problem: 'x' }, { type: 'back' }, { type: 'edit' }, { type: 'save', progress: 'y' }] as const)
    expect(exportStep(done, event)).toBe(done)
  expect(exportStep(START, { type: 'saved', name: 'a.pdf' })).toBe(START)
  expect(exportStep({ kind: 'prepared', result, problem: null }, { type: 'saved', name: 'a.pdf' })).toEqual({ kind: 'prepared', result, problem: null })
  expect(working(done)).toBe(false)
})

test('T35.3: preparing never starts while the export check waits or refuses, also not by Enter; a prepared file can be saved', () => {
  expect(mayStart(START, true)).toBe(false)
  expect(mayStart(START, false)).toBe(true)
  expect(mayStart({ kind: 'prepared', result, problem: null }, true)).toBe(true)
  expect(mayStart(exportStep(START, { type: 'prepare' }), false)).toBe(false)
  expect(mayStart({ kind: 'done', name: 'a.pdf' }, false)).toBe(false)
})
