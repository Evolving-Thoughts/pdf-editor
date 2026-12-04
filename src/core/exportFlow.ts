// The export dialog's work, as one explicit state (framework-free, ADR-004). The check before
// the export runs beside it and has its own state; the user's choices are plain form values.
import type { ExportResult } from './pdf/exportPipeline'

export interface PreparedExport extends ExportResult {
  name: string
}

export type ExportStep =
  /** The user chooses. `fallback`: the last preparation failed, so the plain export is offered. */
  | { kind: 'settings'; problem: string | null; fallback: boolean }
  | { kind: 'preparing'; progress: string; share: number | null }
  /** A smaller file is ready; the user compares and saves. */
  | { kind: 'prepared'; result: PreparedExport; problem: string | null }
  /** Encrypting and downloading. `from` is the prepared file a failure returns to. */
  | { kind: 'saving'; from: PreparedExport | null; progress: string }
  /** The browser has the file; the dialog says where it went and that nothing left the device. */
  | { kind: 'done'; name: string }

export type ExportEvent =
  | { type: 'prepare' }
  | { type: 'progress'; progress: string; share: number | null }
  /** The preparation is done and the sizes can be compared. */
  | { type: 'ready'; result: PreparedExport }
  /** Encrypting and downloading start, from the prepared file or straight after preparing. */
  | { type: 'save'; progress: string }
  /** The download was handed to the browser. */
  | { type: 'saved'; name: string }
  | { type: 'fail'; problem: string }
  /** A start refused before any work, such as a missing password. */
  | { type: 'refuse'; problem: string }
  | { type: 'back' }
  | { type: 'edit' }

export const START: ExportStep = { kind: 'settings', problem: null, fallback: false }

export function exportStep(step: ExportStep, event: ExportEvent): ExportStep {
  switch (event.type) {
    case 'prepare':
      return step.kind === 'settings' ? { kind: 'preparing', progress: 'PDF wird vorbereitet …', share: null } : step
    case 'progress':
      return step.kind === 'preparing' ? { ...step, progress: event.progress, share: event.share } : step
    case 'ready':
      return step.kind === 'preparing' ? { kind: 'prepared', result: event.result, problem: null } : step
    case 'save':
      if (step.kind === 'prepared') return { kind: 'saving', from: step.result, progress: event.progress }
      return step.kind === 'preparing' ? { kind: 'saving', from: null, progress: event.progress } : step
    case 'saved':
      return step.kind === 'saving' ? { kind: 'done', name: event.name } : step
    case 'fail':
      if (step.kind === 'preparing') return { kind: 'settings', problem: event.problem, fallback: true }
      if (step.kind !== 'saving') return step
      return step.from ? { kind: 'prepared', result: step.from, problem: event.problem } : { kind: 'settings', problem: event.problem, fallback: false }
    case 'refuse':
      return step.kind === 'settings' || step.kind === 'prepared' ? { ...step, problem: event.problem } : step
    case 'back':
      return step.kind === 'prepared' ? START : step
    case 'edit':
      return step.kind === 'settings' ? START : step
  }
}

export const working = (step: ExportStep) => step.kind === 'preparing' || step.kind === 'saving'
