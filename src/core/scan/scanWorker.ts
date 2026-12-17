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
  postMessage(message: ScanRequest, transfer?: Transferable[]): void
  terminate(): void
}

export const spawnScanWorker = (): ScanWorkerLike => new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' })

/** Asks the worker, one answer per request; a crash fails everything still waiting, and `close` ends it. */
export class ScanAnalyst {
  private worker: ScanWorkerLike | null = null
  private next = 0
  private waiting = new Map<number, { resolve: (reply: ScanReply) => void; reject: (error: unknown) => void }>()
  private readonly spawn: () => ScanWorkerLike

  constructor(spawn: () => ScanWorkerLike = spawnScanWorker) { this.spawn = spawn }

  private ask(request: ScanAsk): Promise<ScanReply> {
    const worker = this.worker ??= this.started()
    const id = ++this.next
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      worker.postMessage({ ...request, id })
    })
  }
  private started(): ScanWorkerLike {
    const worker = this.spawn()
    worker.onmessage = event => {
      const reply = event.data, entry = this.waiting.get(reply.id)
      if (!entry) return
      this.waiting.delete(reply.id)
      if (reply.kind === 'error') entry.reject(new Error(reply.message))
      else entry.resolve(reply)
    }
    worker.onerror = event => {
      event.preventDefault?.()
      this.fail(new Error('scan worker failed'))
    }
    return worker
  }
  private fail(error: unknown) {
    for (const entry of this.waiting.values()) entry.reject(error)
    this.waiting.clear()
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
