// Claude 7: when the PDF.js worker cannot be loaded (connection cut on the first visit), opening says that a part of the app is
// missing instead of calling the PDF damaged, and the next attempt starts a new worker instead of failing for good.
import { afterEach, expect, test, vi } from 'vitest'

const pdfjs = vi.hoisted(() => ({ workers: [] as unknown[], ports: [] as unknown[] }))
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  PDFWorker: { create: ({ port }: { port: unknown }) => { pdfjs.ports.push(port); return { destroy() {} } } },
  getDocument: (params: { worker?: unknown }) => {
    pdfjs.workers.push(params.worker)
    return { promise: Promise.resolve({ numPages: 1 }), destroy: async () => {} }
  },
}))

import { loadPdf } from '../../src/core/pdf/loadPdf'
import { DocumentProblem } from '../../src/core/pdf/documentBudget'

/** A module worker that loads (says „ready“ like pdf.worker.mjs) or fails to load (an error event, no message). */
function workerThat(loads: boolean) {
  const made: FakeWorker[] = []
  class FakeWorker extends EventTarget {
    ended = false
    constructor() {
      super()
      made.push(this)
      queueMicrotask(() => this.dispatchEvent(loads
        ? Object.assign(new Event('message'), { data: { sourceName: 'worker', targetName: 'main', action: 'ready', data: new Uint8Array() } })
        : new Event('error')))
    }
    postMessage() {}
    terminate() { this.ended = true }
  }
  return { FakeWorker, made }
}

afterEach(() => { vi.unstubAllGlobals(); pdfjs.workers.length = 0; pdfjs.ports.length = 0 })

test('a worker that cannot be loaded is said as a missing part of the app, not as a damaged PDF; the next opening tries again', async () => {
  const broken = workerThat(false)
  vi.stubGlobal('Worker', broken.FakeWorker)
  const failed = await loadPdf('a.pdf', new Uint8Array([1, 2, 3])).catch(problem => problem)
  expect(failed).toBeInstanceOf(DocumentProblem)
  expect((failed as DocumentProblem).reason.key).toBe('pages.appPartMissing')
  expect(broken.made.map(worker => worker.ended)).toEqual([true])
  expect(pdfjs.workers).toEqual([])

  const working = workerThat(true)
  vi.stubGlobal('Worker', working.FakeWorker)
  const handle = await loadPdf('a.pdf', new Uint8Array([1, 2, 3]))
  expect(pdfjs.ports).toEqual([working.made[0]])
  expect(pdfjs.workers).toHaveLength(1)
  await handle.destroy()
  expect(working.made[0].ended).toBe(true)
})
