// Why an entry of „Zuletzt bearbeitet“ did not open, said once and only as far as it is known (framework-free, ADR-004).
import { MessageError, msg, say } from '../../i18n'
import { LeaveFailedError } from '../documentSwitch'
import { DocumentProblem } from '../pdf/documentBudget'
import { leaveFailure } from '../pdf/openFailure'

/** The sentence in the current language. Opening changes nothing that is stored, so it says that the entry stays; only with a
 *  document open does it say that this one stays too. */
export function draftOpenFailure(name: string, problem: unknown, documentOpen: boolean): string {
  if (problem instanceof LeaveFailedError) return leaveFailure()
  const reason = problem instanceof DocumentProblem ? problem.reason : problem instanceof MessageError ? problem.msg : null
  return [msg('pages.openFailed', name), reason, msg('pages.draftKept'), documentOpen ? msg('pages.openKept') : null]
    .flatMap(part => part ? [say(part)] : []).join(' ')
}
