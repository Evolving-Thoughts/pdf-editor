// The dry run of the confirmation dialog as one explicit state (T26.4, Teil A
// „Zustand als Typ“). The work runs in the export worker and pdf.js; this type only
// says which result belongs to which document state. Framework-free (ADR-004).
import type { PagePlan } from './redaction/removePlan'
import type { PreparedRedaction } from './pdf/redactDocument'
import type { Text } from '../i18n'

/** What the dialog says while the dry run works. */
export type RedactionStep = 'reading' | 'images' | 'checking'

export type RedactionRun =
  | { phase: 'idle' }
  /** Worker and pdf.js: compose, remove, images, fonts, verification. `version`: the editing state it started from. */
  | { phase: 'planning'; runId: string; version: number; step: RedactionStep }
  /** The finished result, verified; published only while the document stays at `version`. */
  | { phase: 'ready'; runId: string; version: number; plans: PagePlan[]; result: PreparedRedaction }
  /** Nothing applied. */
  | { phase: 'failed'; runId: string; version: number; message: Text }

export type RedactionRunEvent =
  | { type: 'start'; runId: string; version: number }
  | { type: 'step'; runId: string; step: RedactionStep }
  | { type: 'ready'; runId: string; result: PreparedRedaction }
  | { type: 'fail'; runId: string; message: Text }
  /** The document changed: a result for the old state expires. */
  | { type: 'changed'; version: number }
  | { type: 'close' }

export const IDLE: RedactionRun = { phase: 'idle' }

export function redactionRun(run: RedactionRun, event: RedactionRunEvent): RedactionRun {
  switch (event.type) {
    case 'start': return { phase: 'planning', runId: event.runId, version: event.version, step: 'reading' }
    case 'close': return IDLE
    case 'changed': return run.phase !== 'idle' && run.version !== event.version ? IDLE : run
    default:
      // A message from an earlier run never finishes this one.
      if (run.phase !== 'planning' || run.runId !== event.runId) return run
      if (event.type === 'step') return { ...run, step: event.step }
      if (event.type === 'ready') return { phase: 'ready', runId: run.runId, version: run.version, plans: event.result.plans, result: event.result }
      return { phase: 'failed', runId: run.runId, version: run.version, message: event.message }
  }
}

/** The result to publish, only while the document is still at the state the dry run started from. */
export function publishable(run: RedactionRun, version: number): PreparedRedaction | null {
  return run.phase === 'ready' && run.version === version ? run.result : null
}
