// Why a file could not be opened, said once and only as far as it is known (framework-free, ADR-004).
import { DocumentProblem } from './documentBudget'
import { IncorrectPasswordError } from './unlockPdf'

/** Readers accept the header a little after the start of the file. */
const HEADER_WINDOW = 1024
const HEADER = '%PDF-'

/** The cause for bytes no PDF reader could open: empty, not a PDF at all, or a damaged PDF. */
export function unreadableReason(bytes: Uint8Array): string {
  if (!bytes.length) return 'Die Datei ist leer.'
  const start = String.fromCharCode(...bytes.subarray(0, HEADER_WINDOW))
  return start.includes(HEADER) ? 'Die PDF-Datei ist beschädigt und lässt sich nicht lesen.' : 'Die Datei ist kein PDF.'
}

/** The sentence for a failed opening. Only with a document open does it say that this one stays. */
export function openFailure(fileName: string, problem: unknown, documentOpen: boolean): string {
  if (problem instanceof IncorrectPasswordError) return problem.message
  const failed = `„${fileName}“ konnte nicht geöffnet werden.`
  if (!(problem instanceof DocumentProblem)) return failed
  return [failed, problem.reason, documentOpen ? 'Der bisherige Stand bleibt geöffnet.' : ''].filter(Boolean).join(' ')
}
