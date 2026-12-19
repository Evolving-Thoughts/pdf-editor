// Export-Freigabe (T33.6, CONTEXT.md): whether the file may go out after the structure check, the redaction and its cross-check,
// and what must still be confirmed first. One pure decision; the export dialog only keeps the confirmed points and shows the open
// ones. Framework-free (ADR-004).
import { CHECK_INCOMPLETE, rejection, type Assessment, type PreflightReport } from './pdf/preflight'
import { appliedCheckLines, redactionCheck, redactionCheckLines, type RedactionCheck } from './redactionImpact'
import type { DocumentPage } from './pages'
import { APP_PART_MISSING, missingAppPart } from './pdf/appPart'
import { msg, type Msg } from '../i18n'

/** One thing the person confirms: a finding of the structure check, the text problems, the cut areas, what the cross-check found. */
export type ClearancePoint = `structure:${Assessment['kind']}` | 'text' | 'cut' | 'residue'

/** What is known before the file may go out. */
export type ExportClearance =
  /** The check still runs: nothing goes out yet. */
  | { kind: 'checking' }
  /** The check refuses the file outright. */
  | { kind: 'rejected'; reason: Msg }
  /** `asked`: every point that needs a confirmation, in the order shown; `open`: those not yet confirmed. `clean`: nothing found
   *  at all. The export is blocked while `open` is not empty. */
  | { kind: 'checked'; asked: readonly ClearancePoint[]; open: readonly ClearancePoint[]; clean: boolean; cut: Msg | null; residue: Msg | null }

/** The report that stands in for a check that failed: the file is not known, so it must be confirmed (never „keine Probleme“). */
export const FAILED_CHECK: PreflightReport = {
  rebuilt: true, textIssues: [], xmpDropped: false, assessments: [{ kind: 'signature', state: 'unknown', decision: 'confirm', message: CHECK_INCOMPLETE }],
}

/** The report for a check that failed with `problem`: a missing part of the app is said as such (Claude review 3). */
export const failedCheck = (problem: unknown): PreflightReport => missingAppPart(problem)
  ? { ...FAILED_CHECK, assessments: [{ ...FAILED_CHECK.assessments[0], message: APP_PART_MISSING }] }
  : FAILED_CHECK

/** The decision: the report (null while checking), the redaction as measured when applied, and the points confirmed so far. */
export function exportClearance(report: PreflightReport | null, redaction: RedactionCheck | null, confirmed: ReadonlySet<ClearancePoint>): ExportClearance {
  if (!report) return { kind: 'checking' }
  const refused = rejection(report)
  if (refused) return { kind: 'rejected', reason: refused.message }
  const cut = redaction ? redactionCheckLines(redaction).cut : null
  const residue = appliedCheckLines(report.redaction).residue
  const asked: ClearancePoint[] = [
    ...report.assessments.filter(item => item.decision === 'confirm').map(item => `structure:${item.kind}` as const),
    ...(report.textIssues.length ? ['text' as const] : []),
    ...(cut ? ['cut' as const] : []),
    ...(residue ? ['residue' as const] : []),
  ]
  const clean = !report.xmpDropped && report.assessments.every(item => item.decision === 'ok') && !report.textIssues.length
  return { kind: 'checked', asked, open: asked.filter(point => !confirmed.has(point)), clean, cut, residue }
}

/** Whether the export waits: while checking, when refused, and while a point is open. */
export const exportBlocked = (clearance: ExportClearance) => clearance.kind !== 'checked' || clearance.open.length > 0

/** The last word before any export work starts, whatever comes out (PDF, shared PDF, page images) and wherever it goes: pending
 *  redactions are not removed yet, and a state that changed since the check is not the one the person confirmed. Null: go. */
export function exportGate(state: { redactionsPending: boolean; checkedVersion: number | null; version: number }): Msg | null {
  if (state.redactionsPending) return msg('export.redactionsPending')
  if (state.checkedVersion !== state.version) return msg('export.changedSinceCheck')
  return null
}

/** What extracting pages takes: a refusal, or what the user must confirm first; the same rules as the export clearance, for the
 *  chosen pages (`pages`: those pages in the extracted order, for cut areas). Null means the check failed. */
export function reviewExtraction(report: PreflightReport | null, pages: readonly DocumentPage[] = []): { rejected?: Msg; confirm: Msg[] } {
  const clearance = exportClearance(report ?? FAILED_CHECK, redactionCheck(pages), new Set())
  if (clearance.kind === 'rejected') return { rejected: clearance.reason, confirm: [] }
  if (clearance.kind !== 'checked') return { confirm: [CHECK_INCOMPLETE] }
  return {
    confirm: clearance.asked.map(point => point === 'text' ? msg('export.check.unrenderable')
      : point === 'cut' ? clearance.cut!
      : point === 'residue' ? clearance.residue!
      : (report ?? FAILED_CHECK).assessments.find(item => `structure:${item.kind}` === point)!.message),
  }
}
