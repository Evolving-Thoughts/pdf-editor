import { expect, test } from 'vitest'
import { assertFileBudget, DocumentProblem, MAX_PDF_BYTES } from '../../src/core/pdf/documentBudget'
import { IncorrectPasswordError } from '../../src/core/pdf/unlockPdf'
import { openFailure, unreadableReason } from '../../src/core/pdf/openFailure'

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
  const broken = new DocumentProblem(unreadableReason(bytes('kein pdf')))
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
