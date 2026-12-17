// The export dialog's work, as one explicit state (framework-free, ADR-004). The check before
// the export runs beside it and has its own state; the user's choices are plain form values.
import type { ExportResult } from './pdf/exportPipeline'
import type { Delivery } from './exportDelivery'
import { msg, type Text } from '../i18n'

export interface PreparedExport extends ExportResult {
  name: string
}

export type ExportStep =
  /** The user chooses. `fallback`: the last preparation failed, so the plain export is offered. */
  | { kind: 'settings'; problem: Text | null; fallback: boolean }
  /** `way`: where the file goes once prepared (T39.7). */
  | { kind: 'preparing'; progress: Text; share: number | null; way: Delivery }
  /** A file is ready; the user compares and saves or shares it. `notice`: why it waits here (a share needs one more press). */
  | { kind: 'prepared'; result: PreparedExport; problem: Text | null; notice?: Text }
  /** Encrypting and handing over. `from` is the prepared file a failure returns to. */
  | { kind: 'saving'; from: PreparedExport | null; progress: Text; way: Delivery }
  /** The browser has the file; the dialog says where it went and that nothing left the device. */
  | { kind: 'done'; name: string; way: Delivery }

export type ExportEvent =
  | { type: 'prepare'; way: Delivery }
  | { type: 'progress'; progress: Text; share: number | null }
  /** The preparation is done and the sizes can be compared. */
  | { type: 'ready'; result: PreparedExport }
  /** Encrypting and downloading start, from the prepared file or straight after preparing. */
  | { type: 'save'; progress: Text; way: Delivery }
  /** The download was handed to the browser, or the share sheet took the file. */
  | { type: 'saved'; name: string }
  /** The file is ready but did not go out: the share sheet was closed, or needs one more press. */
  | { type: 'held'; result: PreparedExport; notice: Text | null }
  | { type: 'fail'; problem: Text }
  /** A start refused before any work, such as a missing password. */
  | { type: 'refuse'; problem: Text }
  | { type: 'back' }
  | { type: 'edit' }

export const START: ExportStep = { kind: 'settings', problem: null, fallback: false }

export function exportStep(step: ExportStep, event: ExportEvent): ExportStep {
  switch (event.type) {
    case 'prepare':
      return step.kind === 'settings' ? { kind: 'preparing', progress: msg('export.preparing'), share: null, way: event.way } : step
    case 'progress':
      return step.kind === 'preparing' ? { ...step, progress: event.progress, share: event.share } : step
    case 'ready':
      return step.kind === 'preparing' ? { kind: 'prepared', result: event.result, problem: null } : step
    case 'save':
      if (step.kind === 'prepared') return { kind: 'saving', from: step.result, progress: event.progress, way: event.way }
      return step.kind === 'preparing' ? { kind: 'saving', from: null, progress: event.progress, way: event.way } : step
    case 'saved':
      return step.kind === 'saving' ? { kind: 'done', name: event.name, way: step.way } : step
    case 'held':
      return step.kind === 'saving' ? { kind: 'prepared', result: event.result, problem: null, ...(event.notice ? { notice: event.notice } : {}) } : step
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

/** Whether „Vorbereiten“ or „Herunterladen“ may start now (T35.3): never while working or done, and preparing never while the
 *  export check waits or refuses (`blocked`), however it is asked for (a click, Enter in a field). */
export const mayStart = (step: ExportStep, blocked: boolean) => step.kind === 'prepared' || (step.kind === 'settings' && !blocked)

/** The one gate in front of every way out (T35.3, T39.7): „PDF herunterladen“, „Teilen …“ and Enter all ask here, so sharing has
 *  no path past the export check, its confirmations or the password. `refusal`: what the form still lacks (password, target size).
 *  Null: nothing starts. The way only says where the file goes afterwards; it never changes the answer. */
export type StartDecision = { start: 'prepare' | 'save'; way: Delivery } | { refuse: Text } | null
export function requestStart(step: ExportStep, gate: { blocked: boolean; refusal: Text | null; way: Delivery }): StartDecision {
  if (!mayStart(step, gate.blocked)) return null
  if (gate.refusal) return { refuse: gate.refusal }
  return { start: step.kind === 'prepared' ? 'save' : 'prepare', way: gate.way }
}
