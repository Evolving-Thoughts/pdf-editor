// The picture work of scanning runs in a worker (T39.10), so the dialog stays responsive while a 12-megapixel photo is looked at.
// One worker per scan dialog; the picture is copied in, the straightened one is handed back without a copy.
import { guessCorners, type CornerGuess } from './findSheet'
import type { Quad } from './geometry'
import { warp, type Rgba } from './raster'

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

export interface ScanWorkerLike {
  onmessage: ((event: MessageEvent<ScanReply>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
  postMessage(message: ScanRequest, transfer?: Transferable[]): void
  terminate(): void
}

export const spawnScanWorker = (): ScanWorkerLike => new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' })

/** How long one picture may take in the worker; a 12-megapixel photo needs a few seconds. */
export const SCAN_DEADLINE_MS = 60_000

/** Asks the worker, one answer per request; a crash, an unreadable answer or a missed deadline fails everything still
 *  waiting and ends the worker, the next request starts a new one (Codex 7). `close` ends it. */
export class ScanAnalyst {
  private worker: ScanWorkerLike | null = null
  private next = 0
  private waiting = new Map<number, { resolve: (reply: ScanReply) => void; reject: (error: unknown) => void; timer: ReturnType<typeof setTimeout> }>()
  private readonly spawn: () => ScanWorkerLike
  private readonly deadlineMs: number

  constructor(spawn: () => ScanWorkerLike = spawnScanWorker, deadlineMs = SCAN_DEADLINE_MS) {
    this.spawn = spawn
    this.deadlineMs = deadlineMs
  }

  private ask(request: ScanAsk): Promise<ScanReply> {
    const worker = this.worker ??= this.started()
    const id = ++this.next
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error('scan worker timed out')), this.deadlineMs)
      this.waiting.set(id, { resolve, reject, timer })
      try { worker.postMessage({ ...request, id }) }
      catch (error) { this.fail(error) }
    })
  }
  private started(): ScanWorkerLike {
    const worker = this.spawn()
    worker.onmessage = event => {
      const reply = event.data, entry = this.waiting.get(reply.id)
      if (!entry) return
      this.waiting.delete(reply.id)
      clearTimeout(entry.timer)
      if (reply.kind === 'error') entry.reject(new Error(reply.message))
      else entry.resolve(reply)
    }
    worker.onerror = event => {
      event.preventDefault?.()
      this.fail(new Error('scan worker failed'))
    }
    worker.onmessageerror = () => this.fail(new Error('scan worker answer unreadable'))
    return worker
  }
  private fail(error: unknown) {
    const waiting = [...this.waiting.values()]
    this.waiting.clear()
    for (const entry of waiting) { clearTimeout(entry.timer); entry.reject(error) }
    this.worker?.terminate()
    this.worker = null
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
  close() { this.fail(new DOMException('closed', 'AbortError')) }
}
