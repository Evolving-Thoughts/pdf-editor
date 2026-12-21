// The picture work of scanning runs in a worker (T39.10), so the dialog stays responsive while a 12-megapixel photo is looked at.
// One worker per scan dialog; the picture is copied in, the straightened one is handed back without a copy.
import { guessCorners, type CornerGuess } from './findSheet'
import type { Quad } from './geometry'
import { warp, type Rgba } from './raster'
import { WorkerJobs, type WorkerFailures, type WorkerLike } from '../workerJob'

type ScanAsk =
  | { kind: 'guess'; image: Rgba; mode: 'photo' | 'page' }
  | { kind: 'warp'; image: Rgba; quad: Quad; width: number; height: number }
export type ScanRequest = ScanAsk & { id: number }
export type ScanReply =
  | { id: number; kind: 'guess'; guess: CornerGuess }
  | { id: number; kind: 'warp'; image: Rgba }
  | { id: number; kind: 'error'; message: string }

/** What the worker does with one request; plain, so tests call it directly. */
export function answerScan(request: ScanRequest): ScanReply {
  try {
    if (request.kind === 'guess') return { id: request.id, kind: 'guess', guess: guessCorners(request.image, request.mode) }
    return { id: request.id, kind: 'warp', image: warp(request.image, request.quad, request.width, request.height) }
  } catch (error) {
    return { id: request.id, kind: 'error', message: error instanceof Error ? error.message : String(error) }
  }
}

export type ScanWorkerLike = WorkerLike<ScanRequest, ScanReply>

const spawnScanWorker = (): ScanWorkerLike => new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' })

/** How long one picture may take in the worker; a 12-megapixel photo needs a few seconds. */
const SCAN_DEADLINE_MS = 60_000

const SCAN_FAILURES: WorkerFailures = {
  aborted: () => new DOMException('aborted', 'AbortError'),
  timedOut: () => new Error('scan worker timed out'),
  crashed: event => {
    event.preventDefault?.()
    return new Error('scan worker failed')
  },
  unreadable: () => new Error('scan worker answer unreadable'),
  unsent: problem => problem,
}

/** Asks the worker, one answer per request; a crash, an unreadable answer or a missed deadline fails everything still
 *  waiting and ends the worker, the next request starts a new one (Codex 7). `close` ends it. */
export class ScanAnalyst {
  private next = 0
  private readonly jobs: WorkerJobs<ScanRequest, ScanReply>
  private readonly deadlineMs: number

  constructor(spawn: () => ScanWorkerLike = spawnScanWorker, deadlineMs = SCAN_DEADLINE_MS) {
    this.jobs = new WorkerJobs(spawn, SCAN_FAILURES)
    this.deadlineMs = deadlineMs
  }

  private ask(request: ScanAsk): Promise<ScanReply> {
    const id = ++this.next
    return this.jobs.run<ScanReply>({
      request: { ...request, id },
      timeoutMs: this.deadlineMs,
      read: reply => {
        if (reply.id !== id) return null
        return reply.kind === 'error' ? { error: new Error(reply.message) } : { value: reply }
      },
    })
  }

  async guess(image: Rgba, mode: 'photo' | 'page'): Promise<CornerGuess> {
    const reply = await this.ask({ kind: 'guess', image, mode })
    if (reply.kind !== 'guess') throw new Error('unexpected answer')
    return reply.guess
  }
  async warp(image: Rgba, quad: Quad, size: { width: number; height: number }): Promise<Rgba> {
    const reply = await this.ask({ kind: 'warp', image, quad, width: size.width, height: size.height })
    if (reply.kind !== 'warp') throw new Error('unexpected answer')
    return reply.image
  }
  close() { this.jobs.close(new DOMException('closed', 'AbortError')) }
}
