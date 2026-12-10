import { expect, test } from 'vitest'
import { assertFileBudget, DocumentProblem, MAX_PDF_BYTES } from '../../src/core/pdf/documentBudget'
import { IncorrectPasswordError } from '../../src/core/pdf/unlockPdf'
import { openFailure, unreadableReason as reasonOf } from '../../src/core/pdf/openFailure'
import { LeaveFailedError } from '../../src/core/documentSwitch'
import { say, setLocale } from '../../src/i18n'

const unreadableReason = (input: Uint8Array) => say(reasonOf(input))

const bytes = (text: string) => new TextEncoder().encode(text)

test('names the one cause that applies to the bytes that could not be read', () => {
  expect(unreadableReason(new Uint8Array())).toBe('Die Datei ist leer.')
  expect(unreadableReason(bytes('Hallo, ich bin ein Brief.'))).toBe('Die Datei ist kein PDF.')
  expect(unreadableReason(bytes('%PDF-1.7\n1 0 obj kaputt'))).toBe('Die PDF-Datei ist beschädigt und lässt sich nicht lesen.')
  // Some files carry a few bytes before the header; readers accept that.
  expect(unreadableReason(bytes('\n\n  %PDF-1.4 kaputt'))).toBe('Die PDF-Datei ist beschädigt und lässt sich nicht lesen.')
})

const budgetProblem = () => { try { assertFileBudget(MAX_PDF_BYTES + 1) } catch (problem) { return problem } }

test('on the start page nothing is said about a document that stays open', () => {
  const broken = new DocumentProblem(reasonOf(bytes('kein pdf')))
  expect(openFailure('brief.pdf', broken, false)).toBe('„brief.pdf“ konnte nicht geöffnet werden. Die Datei ist kein PDF.')
  expect(openFailure('brief.pdf', broken, true)).toBe('„brief.pdf“ konnte nicht geöffnet werden. Die Datei ist kein PDF. Der bisherige Stand bleibt geöffnet.')
  expect(openFailure('gross.pdf', budgetProblem(), false)).toMatch(/^„gross\.pdf“ konnte nicht geöffnet werden\. Die Datei ist mit .* zu groß\. Möglich sind bis zu .*\.$/)
  expect(openFailure('gross.pdf', budgetProblem(), false)).not.toMatch(/bisherige/)
})

test('a wrong password and unknown problems keep their own words', () => {
  expect(openFailure('x.pdf', new IncorrectPasswordError(), false)).toBe('Das Passwort ist falsch. Erneut versuchen oder abbrechen.')
  expect(openFailure('x.pdf', new Error('irgendwas'), false)).toBe('„x.pdf“ konnte nicht geöffnet werden.')
})

test('budget problems while editing still say that nothing changed', () => {
  expect(budgetProblem()).toBeInstanceOf(DocumentProblem)
  expect((budgetProblem() as Error).message).toMatch(/Der bisherige Stand bleibt unverändert\.$/)
})

test('in English the sentence names the same file, cause and size', () => {
  setLocale('en')
  try {
    expect(openFailure('letter.pdf', new DocumentProblem(reasonOf(bytes('no pdf'))), true)).toBe('“letter.pdf” could not be opened. The file is not a PDF. What you had open stays open.')
    expect(openFailure('big.pdf', budgetProblem(), false)).toBe('“big.pdf” could not be opened. At 512 MiB the file is too large. Up to 512 MiB is possible.')
  } finally {
    setLocale('de')
  }
})

test('a document that could not be left is named as such, not the file that was to open (T34)', () => {
  const said = openFailure('neu.pdf', new LeaveFailedError(new Error('weg')), true)
  expect(said).toBe('Das offene Dokument konnte nicht sicher verlassen werden. Der bisherige Stand bleibt geöffnet.')
  expect(said).not.toMatch(/neu\.pdf/)
})
