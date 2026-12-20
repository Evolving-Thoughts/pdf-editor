import type { SourceRun, SourceSelection } from './sourceTypes'
import type { EditFont, EditModel } from './editModel'
import type { PageRect } from '../rects'
import type { EditWay, PageBounds } from './mixedPdf'
import { receivedFailure } from './refusal'
import { MessageError, msg, type Msg } from '../../i18n'
import { runWorkerJob } from '../workerJob'
export interface SourceAnalysis { digest: string; runs: SourceRun[]; blocks: EditModel[]; fonts: EditFont[]; rects: PageRect[] }
export interface SourceEdit { selection: SourceSelection; replacement: string; way?: EditWay }
interface Request { action: 'inspect' | 'preview' | 'glyphs'; chars?: string[]; bytes: ArrayBuffer; selection?: SourceSelection; replacement?: string; edits?: SourceEdit[]; pageIndex?: number; bounds?: PageBounds }
const spawn = () => new Worker(new URL('./sourceText.worker.ts', import.meta.url), { type: 'module' })
/** What the worker posts: a value, or a failure as `postedFailure` writes it. */
interface SourceReply { value?: unknown; error?: string; msg?: Msg }
const aborted = () => new DOMException('Abgebrochen', 'AbortError')
const notStarted = (error: unknown) => error instanceof Error ? error : new MessageError(msg('sourceText.worker.notStarted'))
/** What an ErrorEvent of a worker said; empty fields when its module did not load. */
export interface WorkerFailure { message: string; filename: string; lineno: number; colno: number }
const failureOf = (event: Event): WorkerFailure => {
  const e = event as Partial<ErrorEvent>
  return { message: e.message ?? '', filename: e.filename ?? '', lineno: e.lineno ?? 0, colno: e.colno ?? 0 }
}
/** Said in the console so a failed analysis names its cause (smokes collect this line). */
export const WORKER_FAILED = 'Source text worker failed'
const IDLE_LIMIT = 2
/**
 * Workers of one factory. A worker is watched from its start: a module that fails to load while the worker waits in the
 * pool fires its error before any request has a handler on it. Such a worker is dropped, never handed out, so the next
 * request does not wait for an answer that cannot come. Workers keep no state between requests; reusing one only saves
 * module start-up. Aborted, timed-out or failed workers are always terminated, never reused.
 */
export function sourceWorkerPool(create: () => Worker, limit = IDLE_LIMIT, report: (failure: WorkerFailure) => void = failure => console.error(WORKER_FAILED, failure)) {
  const idle: Worker[] = [], failed = new WeakMap<Worker, WorkerFailure>()
  const start = () => {
    const worker = create()
    worker.addEventListener('error', event => {
      const failure = failureOf(event)
      failed.set(worker, failure)
      report(failure)
      const at = idle.indexOf(worker)
      if (at >= 0) { idle.splice(at, 1); worker.terminate() }
    })
    return worker
  }
  return {
    /** Start workers ahead of the first request (e.g. when the panel opens). */
    warm(count = 1) { while (idle.length < Math.min(count, limit)) idle.push(start()) },
    take: () => idle.pop() ?? start(),
    /** After an answer: kept for the next request while the pool has room and the worker never failed. */
    give(worker: Worker) { if (idle.length < limit && !failed.has(worker)) idle.push(worker); else worker.terminate() },
    get idle() { return idle.length },
  }
}
type Pool = ReturnType<typeof sourceWorkerPool>
let pool: Pool | undefined
const defaultPool = () => (pool ??= sourceWorkerPool(spawn))
export function warmSourceWorkers(count = 1) {
  if (typeof Worker === 'undefined') return
  defaultPool().warm(count)
}
/** One worker per request at a time. Termination covers parser/font code too,
 * not just cooperative cancellation after an expensive operation completes.
 * `create` runs one request on its own worker; `from` takes it from a pool. */
export function sourceTextRequest<T>(request: Request, signal: AbortSignal, create?: () => Worker, timeoutMs = 30000, from: Pool | undefined = create ? undefined : defaultPool()): Promise<T> {
  if (signal.aborted) return Promise.reject(aborted())
  let worker: Worker | undefined
  const take = () => (worker = from ? from.take() : create!())
  // A worker that answered, even with a refusal, is fit for the next request; any other ending terminates it.
  const idle = from ? () => from.give(worker!) : undefined
  return runWorkerJob<Request, SourceReply, T>(take, {
    // The copy runs inside the deadline, as before the worker module.
    request: () => {
      let bytes: ArrayBuffer
      try { bytes = request.bytes.slice(0) } catch (error) { throw notStarted(error) }
      return { request: { ...request, bytes }, transfer: [bytes] }
    },
    signal,
    timeoutMs,
    read: data => data.error ? { error: receivedFailure({ error: data.error, msg: data.msg }) } : { value: data.value as T },
  }, {
    aborted,
    timedOut: () => new MessageError(msg('sourceText.unchanged', msg('sourceText.worker.timeout'))),
    crashed: () => new MessageError(msg('sourceText.unchanged', msg('sourceText.worker.crashed'))),
    unreadable: () => new MessageError(msg('sourceText.worker.unreadable')),
    unsent: notStarted,
  }, idle)
}
export const inspectSource = (bytes: ArrayBuffer, signal: AbortSignal, pageIndex?: number, bounds?: PageBounds) => sourceTextRequest<SourceAnalysis>({ action: 'inspect', bytes, pageIndex, bounds }, signal)
export const previewSource = (bytes: ArrayBuffer, selection: SourceSelection, replacement: string, signal: AbortSignal, bounds?: PageBounds) => sourceTextRequest<ArrayBuffer>({ action: 'preview', bytes, selection, replacement, bounds }, signal)
/** Several proved paragraphs of one page, checked together in one candidate. */
export const previewSources = (bytes: ArrayBuffer, edits: SourceEdit[], signal: AbortSignal, bounds?: PageBounds) =>
  sourceTextRequest<ArrayBuffer>({ action: 'preview', bytes, edits, bounds }, signal)
/** Bounds as a cache key: the same page bytes with another crop or other redactions is another analysis. */
const boundsKey = (bounds: PageBounds | undefined) => JSON.stringify(bounds ?? {})

/** Analyses per source buffer, page and bounds. A source buffer is immutable (a page
 * revision creates a new buffer), so a cached analysis stays valid; only
 * successful analyses are kept. */
const analyses = new WeakMap<ArrayBuffer, Map<string, Promise<SourceAnalysis>>>()
export function cachedInspection(bytes: ArrayBuffer, pageIndex: number, signal: AbortSignal, bounds?: PageBounds): Promise<SourceAnalysis> {
  let pages = analyses.get(bytes)
  if (!pages) analyses.set(bytes, (pages = new Map()))
  const key = `${pageIndex}:${boundsKey(bounds)}`
  const hit = pages.get(key)
  if (hit) return abortable(hit, signal)
  // The shared request runs to completion even if this caller leaves; others may wait for it.
  const shared = inspectSource(bytes, new AbortController().signal, pageIndex, bounds)
  pages.set(key, shared)
  shared.catch(() => { if (pages.get(key) === shared) pages.delete(key) })
  return abortable(shared, signal)
}
/** Background analysis of a page the user is likely to open next. */
export function prefetchInspection(bytes: ArrayBuffer, pageIndex: number, bounds?: PageBounds) {
  if (analyses.get(bytes)?.has(`${pageIndex}:${boundsKey(bounds)}`)) return
  void cachedInspection(bytes, pageIndex, new AbortController().signal, bounds).catch(() => undefined)
}
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(aborted())
  return new Promise((resolve, reject) => {
    const abort = () => reject(aborted())
    signal.addEventListener('abort', abort, { once: true })
    promise.then(value => { signal.removeEventListener('abort', abort); resolve(value) }, error => { signal.removeEventListener('abort', abort); reject(error) })
  })
}

/** Reply of the search for missing characters (T21.8): fonts that lend them. */
export interface GlyphSources { fonts: EditFont[]; found: [string, number][]; absent: string[] }
/** Per source buffer, paragraph and character: the lending font or null. A
 * buffer never changes, so an answer stays valid for it; a new document or a
 * changed page is a new buffer and searches again. Failed searches are not kept. */
const glyphAnswers = new WeakMap<ArrayBuffer, Map<string, Promise<EditFont | null>>>()
export function glyphSources(bytes: ArrayBuffer, selection: SourceSelection, chars: readonly string[], signal: AbortSignal, bounds?: PageBounds): Promise<Map<string, EditFont | null>> {
  let answers = glyphAnswers.get(bytes)
  if (!answers) glyphAnswers.set(bytes, (answers = new Map()))
  const key = (c: string) => `${selection.digest}\u0000${selection.runId}\u0000${boundsKey(bounds)}\u0000${c}`
  const open = [...new Set(chars)].filter(c => !answers.has(key(c)))
  if (open.length) {
    const shared = sourceTextRequest<GlyphSources>({ action: 'glyphs', bytes, selection, chars: open, bounds }, new AbortController().signal)
    for (const c of open) {
      const one = shared.then(reply => { const hit = reply.found.find(([x]) => x === c); return hit ? reply.fonts[hit[1]] : null })
      answers.set(key(c), one)
      one.catch(() => { if (answers.get(key(c)) === one) answers.delete(key(c)) })
    }
  }
  return abortable(Promise.all(chars.map(c => answers.get(key(c))!.then(font => [c, font] as const))).then(list => new Map(list)), signal)
}
