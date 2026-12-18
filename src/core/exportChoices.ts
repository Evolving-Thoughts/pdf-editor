// What the clean-up choices of the export (T39.9) change in the check the person reads before the file goes out: reduced forms
// are named as such, and the removed information about the file is listed with what stays. Framework-free (ADR-004).
import type { PreflightReport } from './pdf/preflight'
import { msg, type Msg } from '../i18n'

export interface CleanupChoices { reduceForms: boolean; cleanMetadata: boolean; password: boolean }

/** The check as it reads with the choices. Cleaning removes the XMP packet on purpose, so its warning is no news. */
export function checkWithChoices(report: PreflightReport, choices: CleanupChoices): PreflightReport {
  return {
    ...report,
    xmpDropped: report.xmpDropped && !choices.cleanMetadata,
    assessments: report.assessments.map(item =>
      choices.reduceForms && item.kind === 'forms' && item.state === 'present' && item.decision === 'ok' ? { ...item, message: msg('export.check.formsReduced') } : item),
  }
}

/** The lines the check shows openly for the choices, in the order of the switches. */
export function choiceLines(report: PreflightReport | null, choices: CleanupChoices): Msg[] {
  const lines: Msg[] = []
  if (choices.reduceForms && hasForms(report)) lines.push(msg('export.check.formsReduced'))
  if (choices.cleanMetadata) lines.push(msg('export.check.metadataCleaned', !(choices.reduceForms && hasForms(report)), choices.password))
  return lines
}

/** The export holds fillable fields (or the check could not tell): only then „Formulare reduzieren“ is offered. Never for an
 *  XFA form (or where that is not known): its fields live in the XFA data, which reducing would delete with the form. */
export const hasForms = (report: PreflightReport | null) =>
  !!report?.assessments.some(item => item.kind === 'forms' && item.state !== 'none')
  && !report.assessments.some(item => item.kind === 'xfa' && item.state !== 'none')
