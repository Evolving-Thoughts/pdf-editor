import { expect, test, vi } from 'vitest'
import { sourceTextRequest, sourceWorkerPool, type WorkerFailure } from '../../src/core/sourceText/client'

/** A worker whose module loads (answers each request) or fails to load (fires error, answers nothing). */
class FakeWorker extends EventTarget {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onmessageerror: ((event: MessageEvent) => void) | null = null
  terminated = false
  posted = 0
  constructor(private readonly answers = true) { super() }
  postMessage() {
    this.posted++
    if (this.answers) queueMicrotask(() => this.onmessage?.(new MessageEvent('message', { data: { value: 'analysis' } })))
  }
  terminate() { this.terminated = true }
  /** The module did not load: the browser fires error with empty fields. */
  failLoad() {
    const event = Object.assign(new Event('error'), { message: '', filename: '', lineno: 0, colno: 0 })
    this.dispatchEvent(event)
    this.onerror?.(event)
  }
}
const asWorker = (fake: FakeWorker) => fake as unknown as Worker
const bytes = () => new ArrayBuffer(8)

test('a warmed worker whose module fails while it waits is dropped; the next request gets a working one at once', async () => {
  const made: FakeWorker[] = [], failures: WorkerFailure[] = []
  const pool = sourceWorkerPool(() => { const w = new FakeWorker(made.length > 0); made.push(w); return asWorker(w) }, 2, f => failures.push(f))
  pool.warm(1)
  made[0].failLoad()
  expect(made[0].terminated).toBe(true)
  expect(pool.idle).toBe(0)
  // 50 ms: a request on the failed worker would wait for its deadline instead of answering.
  await expect(sourceTextRequest({ action: 'inspect', bytes: bytes() }, new AbortController().signal, undefined, 50, pool)).resolves.toBe('analysis')
  expect(made[0].posted).toBe(0)
  expect(made).toHaveLength(2)
  expect(failures).toEqual([{ message: '', filename: '', lineno: 0, colno: 0 }])
})

test('a worker that fails during its request says so at once and is never reused', async () => {
  const made: FakeWorker[] = [], failures: WorkerFailure[] = []
  const pool = sourceWorkerPool(() => { const w = new FakeWorker(false); made.push(w); return asWorker(w) }, 2, f => failures.push(f))
  const pending = sourceTextRequest({ action: 'inspect', bytes: bytes() }, new AbortController().signal, undefined, 5000, pool)
  made[0].failLoad()
  await expect(pending).rejects.toThrow(/isolierte Textanalyse ist fehlgeschlagen/)
  expect(made[0].terminated).toBe(true)
  expect(pool.idle).toBe(0)
  expect(failures).toHaveLength(1)
})

test('a worker that answered goes back to the pool and is used again; a full pool terminates the rest', async () => {
  const made: FakeWorker[] = []
  const pool = sourceWorkerPool(() => { const w = new FakeWorker(); made.push(w); return asWorker(w) }, 1, vi.fn())
  const ask = () => sourceTextRequest({ action: 'inspect', bytes: bytes() }, new AbortController().signal, undefined, 1000, pool)
  await Promise.all([ask(), ask()])
  expect(made).toHaveLength(2)
  expect(made.filter(w => w.terminated)).toHaveLength(1)
  await ask()
  expect(made).toHaveLength(2)
  expect(pool.idle).toBe(1)
})

test('a worker that failed after its answer, while it waits, is dropped too', async () => {
  const made: FakeWorker[] = []
  const pool = sourceWorkerPool(() => { const w = new FakeWorker(); made.push(w); return asWorker(w) }, 2, vi.fn())
  await sourceTextRequest({ action: 'inspect', bytes: bytes() }, new AbortController().signal, undefined, 1000, pool)
  expect(pool.idle).toBe(1)
  made[0].failLoad()
  expect(pool.idle).toBe(0)
  expect(made[0].terminated).toBe(true)
})
