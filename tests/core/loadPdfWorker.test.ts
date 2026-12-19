import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// A first visit on a bad connection (Claude r3 3): the worker script of PDF.js may hang. Its start has a deadline and can be
// cancelled; reading the file itself, once the worker runs, has none (a large PDF on a slow device takes its time).
const mocks = vi.hoisted(() => ({ reading: null as Promise<unknown> | null, destroyed: 0 }))
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  PDFWorker: { create: () => ({ destroy: () => undefined }) },
  getDocument: () => ({
    promise: mocks.reading ?? Promise.resolve({ numPages: 1 }),
    destroy: async () => { mocks.destroyed += 1 },
  }),
}))

import { loadPdf } from '../../src/core/pdf/loadPdf'
import { appPart, APP_PART_WAIT_MS } from '../../src/core/pdf/appPart'
import { DocumentProblem } from '../../src/core/pdf/documentBudget'
import { say } from '../../src/i18n'

let workers: FakeWorker[]
class FakeWorker extends EventTarget {
  terminated = false
  constructor() { super(); workers.push(this) }
  terminate() { this.terminated = true }
  ready() { this.dispatchEvent(Object.assign(new Event('message'), { data: { action: 'ready' } })) }
}

beforeEach(() => {
  workers = []
  mocks.reading = null
  mocks.destroyed = 0
  vi.useFakeTimers()
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('a worker that never starts ends the opening after the deadline, said as a missing part of the app', async () => {
  const opening = loadPdf('a.pdf', new Uint8Array())
  const failed = expect(opening).rejects.toSatisfy(problem => problem instanceof DocumentProblem && say(problem.reason).startsWith('Ein Teil der App konnte nicht geladen werden'))
  await vi.advanceTimersByTimeAsync(APP_PART_WAIT_MS - 1)
  expect(workers[0].terminated).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await failed
  expect(workers[0].terminated).toBe(true)
})

test('cancelling ends a hanging worker start at once and ends the worker', async () => {
  const cancel = new AbortController()
  const opening = loadPdf('a.pdf', new Uint8Array(), cancel.signal)
  const failed = expect(opening).rejects.toThrow()
  await vi.advanceTimersByTimeAsync(10)
  cancel.abort()
  await failed
  expect(workers[0].terminated).toBe(true)
})

test('once the worker runs, a slow reading of a large file is not cut off', async () => {
  let read!: (value: unknown) => void
  mocks.reading = new Promise(resolve => { read = resolve })
  const opening = loadPdf('gross.pdf', new Uint8Array())
  await vi.advanceTimersByTimeAsync(5)
  workers[0].ready()
  await vi.advanceTimersByTimeAsync(APP_PART_WAIT_MS * 5)
  read({ numPages: 3 })
  expect((await opening).pageCount).toBe(3)
  expect(workers[0].terminated).toBe(false)
})

test('cancelling while the file is read ends the reading and the worker', async () => {
  mocks.reading = new Promise(() => undefined)
  const cancel = new AbortController()
  const opening = loadPdf('gross.pdf', new Uint8Array(), cancel.signal)
  const failed = expect(opening).rejects.toThrow()
  await vi.advanceTimersByTimeAsync(5)
  workers[0].ready()
  await vi.advanceTimersByTimeAsync(5)
  cancel.abort()
  await failed
  expect(mocks.destroyed).toBe(1)
  expect(workers[0].terminated).toBe(true)
})

const missingPart = (problem: unknown) => problem instanceof DocumentProblem && say(problem.reason).startsWith('Ein Teil der App konnte nicht geladen werden')

test('a part loaded on demand when opening (decrypting a protected form) that fails or stalls is a missing part of the app', async () => {
  await expect(appPart(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')))).rejects.toSatisfy(missingPart)
  const stalled = appPart(() => new Promise(() => undefined))
  const failed = expect(stalled).rejects.toSatisfy(missingPart)
  await vi.advanceTimersByTimeAsync(APP_PART_WAIT_MS)
  await failed
  await expect(appPart(async () => 'da')).resolves.toBe('da')
})
