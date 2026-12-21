// Core module: runs one export step in its own worker and owns that worker's life.
// PDF.js keeps its separate worker for viewing. Each job gets a fresh worker, so
// terminating it releases everything, including work pdf-lib cannot interrupt.
import type { ExportProgress, ExportRequest, ExportResult } from './exportPipeline'
import type { PreflightReport } from './preflight'
import type { DocumentSnapshot } from './documentOutput'
import type { ComposedRedaction, FinishInput, FinishOutput } from './redactionPipeline'
import { MessageError, msg, type Msg } from '../../i18n'
import { APP_PART_MISSING, workerNeverLoaded } from './appPart'
import { runWorkerJob, type WorkerLike } from '../workerJob'

const EXPORT_TIMEOUT_MS = 10 * 60 * 1000

export type ExportJob =
  | { jobId: string; kind: 'export'; request: ExportRequest }
  | { jobId: string; kind: 'encrypt'; bytes: Uint8Array; password: string }
  | { jobId: string; kind: 'preflight'; input: DocumentSnapshot }
  | { jobId: string; kind: 'extract'; document: DocumentSnapshot; ids: readonly string[] }
  | { jobId: string; kind: 'redact-compose'; snapshot: DocumentSnapshot }
  | { jobId: string; kind: 'redact-finish'; input: FinishInput }

export type JobResult = ExportResult | Uint8Array | PreflightReport | ComposedRedaction | FinishOutput

export type ExportJobMessage =
  | { jobId: string; type: 'progress'; progress: ExportProgress }
  | { jobId: string; type: 'done'; result: JobResult }
  /** A core text travels as its key and values (structured clone); anything else as its sentence. */
  | { jobId: string; type: 'error'; message: string | Msg }

export type JobWorker = WorkerLike<ExportJob, ExportJobMessage>

const spawnExportWorker = (): JobWorker => new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' })

export interface JobOptions {
  signal?: AbortSignal
  timeoutMs?: number
  onProgress?: (progress: ExportProgress) => void
  spawn?: () => JobWorker
  /** What a crash or timeout tells the user; the export wording by default. */
  failure?: { crashed: Msg; timedOut: Msg }
}

const EXPORT_FAILURE = { crashed: msg('export.failed'), timedOut: msg('export.timedOut') }

const aborted = () => new DOMException('Export abgebrochen.', 'AbortError')
const said = (message: string | Msg) => typeof message === 'string' ? new Error(message) : new MessageError(message)

function runJob<T>(job: ExportJob, { signal, timeoutMs = EXPORT_TIMEOUT_MS, onProgress, spawn = spawnExportWorker, failure = EXPORT_FAILURE }: JobOptions): Promise<T> {
  // Structured clone copies the buffers, so the editor's own bytes stay usable.
  return runWorkerJob<ExportJob, ExportJobMessage, T>(spawn, {
    request: job,
    signal,
    timeoutMs,
    read: data => {
      // A message from another job can never finish this one.
      if (data.jobId !== job.jobId) return null
      if (data.type === 'progress') { onProgress?.(data.progress); return null }
      return data.type === 'error' ? { error: said(data.message) } : { value: data.result as T }
    },
  }, {
    aborted,
    timedOut: () => said(failure.timedOut),
    crashed: event => said(workerNeverLoaded(event) ? APP_PART_MISSING : failure.crashed),
    unreadable: () => said(failure.crashed),
    // A job that cannot be cloned ends here, with its timer, listener and worker (T35.3).
    unsent: problem => problem,
  })
}

let jobs = 0
const nextJobId = () => `export-${Date.now().toString(36)}-${++jobs}`

export const exportInWorker = (request: ExportRequest, options: JobOptions = {}) =>
  runJob<ExportResult>({ jobId: nextJobId(), kind: 'export', request }, options)

export const preflightInWorker = (input: DocumentSnapshot, options: JobOptions = {}) =>
  runJob<PreflightReport>({ jobId: nextJobId(), kind: 'preflight', input }, options)

export const extractInWorker = (document: DocumentSnapshot, ids: readonly string[], options: JobOptions = {}) =>
  runJob<Uint8Array>({ jobId: nextJobId(), kind: 'extract', document, ids }, options)

export const encryptInWorker = (bytes: Uint8Array, password: string, options: JobOptions = {}) =>
  runJob<Uint8Array>({ jobId: nextJobId(), kind: 'encrypt', bytes, password }, options)

const REDACTION_FAILURE = { crashed: msg('export.redactionFailed'), timedOut: msg('export.redactionTimedOut') }

export const composeRedactionInWorker = (snapshot: DocumentSnapshot, options: JobOptions = {}) =>
  runJob<ComposedRedaction>({ jobId: nextJobId(), kind: 'redact-compose', snapshot }, { failure: REDACTION_FAILURE, ...options })

export const finishRedactionInWorker = (input: FinishInput, options: JobOptions = {}) =>
  runJob<FinishOutput>({ jobId: nextJobId(), kind: 'redact-finish', input }, { failure: REDACTION_FAILURE, ...options })
