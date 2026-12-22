import { afterEach, expect, test, vi } from 'vitest'
import { errorText, MessageError, msg, say } from '../../src/i18n'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { encryptInWorker, exportInWorker, type ExportJob, type ExportJobMessage, type JobWorker } from '../../src/core/pdf/exportJob'
import { executeJob } from '../../src/core/pdf/exportWorkerCore'
import { isSecure, selectDocument } from '../../src/core/pdf/documentOutput'
import type { ExportRequest } from '../../src/core/pdf/exportPipeline'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import type { Textbox } from '../../src/core/model'
import { serveFontFiles } from './fontFiles'

serveFontFiles()

afterEach(() => vi.useRealTimers())

class FakeWorker implements JobWorker {
  onmessage: JobWorker['onmessage'] = null
  onerror: JobWorker['onerror'] = null
  onmessageerror: JobWorker['onmessageerror'] = null
  posted: ExportJob[] = []
  terminated = 0
  postMessage(message: ExportJob) { this.posted.push(message) }
  terminate() { this.terminated += 1 }
  emit(message: ExportJobMessage) { this.onmessage?.({ data: message } as MessageEvent<ExportJobMessage>) }
}

const request = { original: new Uint8Array([1]), state: { pages: [], overlays: [] }, size: { mode: 'none' } } satisfies ExportRequest

test('a finished job hands over its result and ends the worker', async () => {
  const worker = new FakeWorker()
  const run = exportInWorker(request, { spawn: () => worker })
  const result = { original: new Uint8Array([9]) }
  worker.emit({ jobId: worker.posted[0].jobId, type: 'done', result })
  await expect(run).resolves.toBe(result)
  expect(worker.terminated).toBe(1)
})

test('aborting ends the worker at once and later messages change nothing', async () => {
  const worker = new FakeWorker(), controller = new AbortController()
  const run = exportInWorker(request, { spawn: () => worker, signal: controller.signal })
  controller.abort()
  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker.terminated).toBe(1)
  expect(worker.onmessage).toBe(null)
})

test('T35.3: a job that cannot be sent (clone error) ends the worker, its timer and its listener', async () => {
  vi.useFakeTimers()
  const worker = new FakeWorker(), controller = new AbortController()
  worker.postMessage = () => { throw new DOMException('could not be cloned', 'DataCloneError') }
  const run = exportInWorker(request, { spawn: () => worker, signal: controller.signal, timeoutMs: 1000 })
  await expect(run).rejects.toMatchObject({ name: 'DataCloneError' })
  expect(worker.terminated).toBe(1)
  expect(worker.onmessage).toBe(null)
  expect(vi.getTimerCount()).toBe(0)
  controller.abort()
  expect(worker.terminated).toBe(1)
})

test('an already aborted job starts no worker', async () => {
  const controller = new AbortController(), spawn = vi.fn(() => new FakeWorker())
  controller.abort()
  await expect(exportInWorker(request, { spawn, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  expect(spawn).not.toHaveBeenCalled()
})

test('a time limit ends the job with a clear message and no file', async () => {
  vi.useFakeTimers()
  const worker = new FakeWorker()
  const run = exportInWorker(request, { spawn: () => worker, timeoutMs: 1000 })
  const failed = expect(run).rejects.toThrow(/zu lange gedauert/)
  await vi.advanceTimersByTimeAsync(1000)
  await failed
  expect(worker.terminated).toBe(1)
})

test('a crashed worker ends the job', async () => {
  const worker = new FakeWorker()
  const run = exportInWorker(request, { spawn: () => worker })
  worker.onerror?.({} as ErrorEvent)
  await expect(run).rejects.toThrow(/fehlgeschlagen/)
  expect(worker.terminated).toBe(1)
})

test('an error reported by the worker reaches the caller', async () => {
  const worker = new FakeWorker()
  const run = exportInWorker(request, { spawn: () => worker })
  worker.emit({ jobId: worker.posted[0].jobId, type: 'error', message: 'Kaputte Seite.' })
  await expect(run).rejects.toThrow('Kaputte Seite.')
})

test('a core text from the worker arrives as a plain object and is said in the chosen language', async () => {
  const worker = new FakeWorker()
  const run = exportInWorker(request, { spawn: () => worker })
  worker.emit({ jobId: worker.posted[0].jobId, type: 'error', message: structuredClone(msg('export.fieldUnsupported', 'Name')) })
  const problem = await run.catch((error: unknown) => error)
  expect(problem).toBeInstanceOf(MessageError)
  expect(errorText(problem, '')).toBe('Das Formularfeld „Name“ wird noch nicht unterstützt.')
  expect(say((problem as MessageError).msg, 'en')).toBe('The form field “Name” is not supported yet.')
})

test('messages of another job are ignored', async () => {
  const worker = new FakeWorker(), progress = vi.fn()
  const run = exportInWorker(request, { spawn: () => worker, onProgress: progress })
  const own = worker.posted[0].jobId
  worker.emit({ jobId: 'fremd', type: 'done', result: { original: new Uint8Array([7]) } })
  worker.emit({ jobId: 'fremd', type: 'progress', progress: { stage: 'structure' } })
  expect(worker.terminated).toBe(0)
  expect(progress).not.toHaveBeenCalled()
  const result = { original: new Uint8Array([1]) }
  worker.emit({ jobId: own, type: 'done', result })
  await expect(run).resolves.toBe(result)
})

test('two jobs have separate identities and workers', async () => {
  const first = new FakeWorker(), second = new FakeWorker()
  const runs = [exportInWorker(request, { spawn: () => first }), exportInWorker(request, { spawn: () => second })]
  expect(first.posted[0].jobId).not.toBe(second.posted[0].jobId)
  first.emit({ jobId: first.posted[0].jobId, type: 'done', result: { original: new Uint8Array([1]) } })
  second.emit({ jobId: second.posted[0].jobId, type: 'done', result: { original: new Uint8Array([2]) } })
  expect((await Promise.all(runs)).map(item => item.original[0])).toEqual([1, 2])
})

test('after a cancelled job the next one runs normally', async () => {
  const cancelled = new FakeWorker(), next = new FakeWorker(), controller = new AbortController()
  const run = exportInWorker(request, { spawn: () => cancelled, signal: controller.signal })
  controller.abort()
  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  const again = exportInWorker(request, { spawn: () => next })
  next.emit({ jobId: next.posted[0].jobId, type: 'done', result: { original: new Uint8Array([5]) } })
  expect((await again).original[0]).toBe(5)
})

test('encryption carries the password only in the job itself', async () => {
  const worker = new FakeWorker()
  const run = encryptInWorker(new Uint8Array([1]), 'geheim', { spawn: () => worker })
  expect(worker.posted[0]).toMatchObject({ kind: 'encrypt', password: 'geheim' })
  worker.emit({ jobId: worker.posted[0].jobId, type: 'done', result: new Uint8Array([2]) })
  await expect(run).resolves.toEqual(new Uint8Array([2]))
})

async function source() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([300, 300])
  page.drawText('Original', { x: 20, y: 250, size: 12, font })
  doc.getForm().createTextField('name').addToPage(page, { x: 20, y: 20, width: 100, height: 20 })
  return doc.save()
}
const box: Textbox = { id: 't', pageId: 'p0', x: 20, y: 200, text: 'Zusatz', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }

test('the worker side writes a real export and reports its stages', async () => {
  const original = await source(), messages: ExportJobMessage[] = [], before = original.slice()
  const pages = await inspectPages(original, 'a.pdf')
  const job: ExportJob = { jobId: 'j', kind: 'export', request: { original, state: { pages, overlays: [{ ...box, pageId: pages[0].id }] }, size: { mode: 'structure' } } }
  await executeJob(job, message => messages.push(message))
  expect(messages.map(message => message.type === 'progress' ? message.progress.stage : message.type)).toEqual(['compose', 'structure', 'done'])
  const done = messages.at(-1)
  if (done?.type !== 'done' || done.result instanceof Uint8Array) throw new Error('Kein Ergebnis')
  const task = getDocument({ data: done.result.original.slice() })
  const text = (await (await (await task.promise).getPage(1)).getTextContent()).items.map(item => ('str' in item ? item.str : '')).join(' ')
  await task.destroy()
  expect(text).toContain('Original')
  expect(text).toContain('Zusatz')
  expect((await PDFDocument.load(done.result.original)).getForm().getFields()).toHaveLength(1)
  expect(original).toEqual(before)
})

test('the result buffers are handed over, not copied', async () => {
  const original = await source(), transfers: (ArrayBuffer[] | undefined)[] = []
  await executeJob({ jobId: 'j', kind: 'export', request: { ...request, original, state: { pages: await inspectPages(original, 'a.pdf'), overlays: [] } } }, (_, transfer) => { transfers.push(transfer) })
  expect(transfers.at(-1)).toHaveLength(1)
})

test('a failing export reports only its message, never document content', async () => {
  const messages: ExportJobMessage[] = []
  await executeJob({ jobId: 'j', kind: 'export', request: { ...request, original: new TextEncoder().encode('geheimer Inhalt'), state: { overlays: [], pages: [{ id: 'p', name: 'a', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 10, height: 10 }, unit: 1, rotation: 0 }] } } }, message => messages.push(message))
  const last = messages.at(-1)!
  expect(last.type).toBe('error')
  expect(JSON.stringify(last)).not.toContain('geheimer Inhalt')
})

test('the worker side answers a check with a plain report', async () => {
  const messages: ExportJobMessage[] = [], transfers: (ArrayBuffer[] | undefined)[] = [], original = await source()
  await executeJob({ jobId: 'j', kind: 'preflight', input: { original, state: { pages: await inspectPages(original, 'a.pdf'), overlays: [{ ...box, text: 'Ω' }] } } }, (message, transfer) => { messages.push(message); transfers.push(transfer) })
  const done = messages.at(-1)
  if (done?.type !== 'done' || !('assessments' in done.result)) throw new Error('Kein Bericht')
  expect(done.result.textIssues[0].characters).toEqual(['Ω'])
  expect(transfers.at(-1)).toEqual([])
})

test('the worker side encrypts', async () => {
  const messages: ExportJobMessage[] = [], original = await source()
  await executeJob({ jobId: 'j', kind: 'encrypt', bytes: original, password: 'geheim' }, message => messages.push(message))
  const done = messages.at(-1)
  if (done?.type !== 'done' || !(done.result instanceof Uint8Array)) throw new Error('Kein Ergebnis')
  await expect(getDocument({ data: done.result.slice() }).promise).rejects.toMatchObject({ name: 'PasswordException' })
})

test('the worker side extracts the chosen pages', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([100, 100])
  doc.addPage([200, 200])
  const original = await doc.save(), pages = await inspectPages(original, 'a.pdf')
  const document = { original, state: { pages, overlays: [] } }, messages: ExportJobMessage[] = []
  await executeJob({ jobId: 'j', kind: 'extract', document, ids: [pages[1].id] }, message => messages.push(message))
  const done = messages.at(-1)
  if (done?.type !== 'done') throw new Error('extract failed')
  const output = await PDFDocument.load(done.result as Uint8Array)
  expect(output.getPages().map(page => page.getWidth())).toEqual([200])
})

test('a selection of a redacted document stays secure', () => {
  const page = { id: 'a', name: 'a', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 1, height: 1 }, unit: 1, rotation: 0 }
  const chosen = selectDocument({ original: new Uint8Array(), state: { overlays: [], pages: [page, { ...page, id: 'b', redacted: true }] } }, ['a'])
  expect(isSecure(chosen.state)).toBe(true)
  expect(chosen.state.pages?.map(item => item.id)).toEqual(['a'])
})

test('the redaction steps run as worker jobs; their bytes are handed over and a failure says that nothing was applied', async () => {
  const original = await source(), pages = await inspectPages(original, 'a.pdf'), transfers: (ArrayBuffer[] | undefined)[] = [], messages: ExportJobMessage[] = []
  const state = { pages, overlays: [], redactions: [{ id: 'r', pageId: pages[0].id, x: 40, y: 40, width: 200, height: 40, fill: 'black' as const }] }
  await executeJob({ jobId: 'c', kind: 'redact-compose', snapshot: { original, state } }, (message, transfer) => { messages.push(message); transfers.push(transfer) })
  const composed = messages.at(-1)
  if (composed?.type !== 'done' || !('composite' in composed.result)) throw new Error('Kein Ergebnis')
  expect(transfers.at(-1)).toHaveLength(2)
  await executeJob({ jobId: 'f', kind: 'redact-finish', input: { removed: composed.result.removed, pages, rasters: [], areas: composed.result.areas, canaries: [], vanish: composed.result.vanish } }, (message, transfer) => { messages.push(message); transfers.push(transfer) })
  const finished = messages.at(-1)
  expect(finished?.type === 'done' && 'kind' in finished.result && finished.result.kind).toBe('done')
  expect(transfers.at(-1)).toHaveLength(1)
  await executeJob({ jobId: 'x', kind: 'redact-compose', snapshot: { original: new TextEncoder().encode('geheimer Inhalt'), state } }, message => messages.push(message))
  const failed = messages.at(-1)!
  expect(failed.type).toBe('error')
  expect(JSON.stringify(failed)).not.toContain('geheimer Inhalt')
})
