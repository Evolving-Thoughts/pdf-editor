import { expect, test } from 'vitest'
import { lockReason as lockMessage, type LockedAction, type LockState } from '../../src/core/locks'
import { say } from '../../src/i18n'

/** The reason as German text, the reference language. */
const lockReason = (state: LockState, action: LockedAction) => { const reason = lockMessage(state, action); return reason && say(reason) }

const free: LockState = { pages: 'shown', pendingPageChange: null, redactionsPending: false, pagesOpen: false, hasPages: true, lifted: false }
const actions = ['export', 'managePages', 'leavePages', 'documentDialog', 'otherView', 'search', 'history', 'tools'] as const

test('nothing is locked in a plain document', () => {
  for (const action of actions) expect(lockReason(free, action)).toBeNull()
})

test('pending redactions lock export, page management, document dialogs and other views, but not search or undo', () => {
  const state = { ...free, redactionsPending: true }
  expect(lockReason(state, 'export')).toBe('Zum Exportieren zuerst die Schwärzung anwenden oder verwerfen.')
  for (const action of ['managePages', 'documentDialog', 'otherView'] as const)
    expect(lockReason(state, action)).toBe('Zuerst die vorgemerkte Schwärzung anwenden oder verwerfen.')
  for (const action of ['search', 'history', 'leavePages'] as const) expect(lockReason(state, action)).toBeNull()
})

test('an open crop, A4 preview or delete question names itself and still lets the page view close', () => {
  expect(lockReason({ ...free, pagesOpen: true, pendingPageChange: 'crop' }, 'export')).toBe('Zuerst den Zuschnitt anwenden oder abbrechen.')
  expect(lockReason({ ...free, pagesOpen: true, pendingPageChange: 'a4' }, 'search')).toBe('Zuerst die A4-Umstellung anwenden oder abbrechen.')
  expect(lockReason({ ...free, pagesOpen: true, pendingPageChange: 'delete' }, 'history')).toBe('Zuerst das Löschen bestätigen oder abbrechen.')
  expect(lockReason({ ...free, pagesOpen: true, pendingPageChange: 'crop' }, 'leavePages')).toBeNull()
  expect(lockReason({ ...free, pagesOpen: true, pendingPageChange: 'crop' }, 'managePages')).toBeNull()
})

test('running page work locks everything with one reason', () => {
  for (const action of actions)
    expect(lockReason({ ...free, pages: 'building', redactionsPending: true }, action)).toBe('Die Seiten werden gerade aktualisiert. Gleich wieder verfügbar.')
})

test('document dialogs wait for the page view to close; an empty document cannot be exported', () => {
  expect(lockReason({ ...free, pagesOpen: true }, 'documentDialog')).toBe('Zuerst die Seitenverwaltung schließen.')
  expect(lockReason({ ...free, hasPages: false }, 'export')).toBe('Das Dokument hat keine Seiten.')
})

test('a lifted foil is for looking: every edit waits until it is laid back, looking and exporting do not', () => {
  const state = { ...free, lifted: true }
  for (const action of ['tools', 'managePages', 'documentDialog', 'otherView', 'history'] as const)
    expect(lockReason(state, action)).toBe('Die Folie ist abgehoben. Zum Bearbeiten wieder auflegen (Esc).')
  for (const action of ['export', 'search', 'leavePages'] as const) expect(lockReason(state, action)).toBeNull()
})

test('„Felder hervorheben“ waits for a lifted foil like the footer did, and for nothing else (T28.8)', () => {
  expect(lockReason({ ...free, lifted: true }, 'highlightFields')).toBe('Die Folie ist abgehoben. Zum Bearbeiten wieder auflegen (Esc).')
  expect(lockReason({ ...free, pendingPageChange: 'crop', redactionsPending: true, pagesOpen: true }, 'highlightFields')).toBeNull()
})

test('a failed page rebuild locks everything but undo and redo, which lead back (T35.2)', () => {
  const state: LockState = { ...free, pages: 'failed', redactionsPending: true }
  expect(lockReason(state, 'history')).toBeNull()
  for (const action of actions.filter(action => action !== 'history')) expect(lockReason(state, action)).toBe('Die Seiten konnten nicht aktualisiert werden. Erneut versuchen oder die letzte Änderung rückgängig machen.')
})
