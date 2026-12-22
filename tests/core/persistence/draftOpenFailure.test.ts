import { expect, test } from 'vitest'
import { LeaveFailedError } from '../../../src/core/documentSwitch'
import { appPartMissing } from '../../../src/core/pdf/appPart'
import { draftOpenFailure } from '../../../src/core/persistence/draftOpenFailure'
import { MessageError, msg, setLocale } from '../../../src/i18n'

const KEPT = 'Der Eintrag bleibt in „Zuletzt bearbeitet“.'

test('an entry that does not open names the known reason and says that it stays', () => {
  expect(draftOpenFailure('brief.pdf', new MessageError(msg('pages.draftPdfMissing')), false))
    .toBe(`„brief.pdf“ konnte nicht geöffnet werden. Im gespeicherten Bearbeitungsstand fehlt die PDF-Datei. ${KEPT}`)
  expect(draftOpenFailure('brief.pdf', appPartMissing(), false)).toMatch(/Ein Teil der App konnte nicht geladen werden.*Der Eintrag bleibt/)
  expect(draftOpenFailure('brief.pdf', new MessageError(msg('pages.draftTooNew')), true)).toMatch(/neueren Version.*Der Eintrag bleibt.*Der bisherige Stand bleibt geöffnet\.$/)
})

test('an unknown reason is not guessed and its technical text not shown', () => {
  expect(draftOpenFailure('brief.pdf', new Error('OperationError: x'), false)).toBe(`„brief.pdf“ konnte nicht geöffnet werden. ${KEPT}`)
})

test('a document that could not be left is about that document, not about the entry', () => {
  expect(draftOpenFailure('brief.pdf', new LeaveFailedError(new Error('x')), true)).toBe('Das offene Dokument konnte nicht sicher verlassen werden. Der bisherige Stand bleibt geöffnet.')
})

test('in English too', () => {
  setLocale('en')
  try { expect(draftOpenFailure('letter.pdf', new Error('x'), false)).toBe('“letter.pdf” could not be opened. The entry stays in Recent PDFs.') } finally { setLocale('de') }
})
