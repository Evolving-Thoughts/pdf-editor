// Why a file could not be opened, said once and only as far as it is known (framework-free, ADR-004).
import { msg, say, type Msg } from '../../i18n'
import { DocumentProblem } from './documentBudget'
import { IncorrectPasswordError } from './unlockPdf'
import { LeaveFailedError } from '../documentSwitch'

/** Readers accept the header a little after the start of the file. */
const HEADER_WINDOW = 1024
const HEADER = '%PDF-'

/** The cause for bytes no PDF reader could open: empty, not a PDF at all, or a damaged PDF. */
export function unreadableReason(bytes: Uint8Array): Msg {
  if (!bytes.length) return msg('pages.fileEmpty')
  const start = String.fromCharCode(...bytes.subarray(0, HEADER_WINDOW))
  return start.includes(HEADER) ? msg('pages.pdfDamaged') : msg('pages.notPdf')
}

/** The shown document could not be left safely (T34): the new one was not opened, the shown one stays. */
export function leaveFailure(): string {
  return [say(msg('pages.leaveFailed')), say(msg('pages.openKept'))].join(' ')
}

/** The sentence for a failed opening, in the current language. Only with a document open does it say that this one stays. */
export function openFailure(fileName: string, problem: unknown, documentOpen: boolean): string {
  if (problem instanceof IncorrectPasswordError) return say(problem.msg)
  if (problem instanceof LeaveFailedError) return leaveFailure()
  const failed = say(msg('pages.openFailed', fileName))
  if (!(problem instanceof DocumentProblem)) return failed
  return [failed, say(problem.reason), documentOpen ? say(msg('pages.openKept')) : ''].filter(Boolean).join(' ')
}
