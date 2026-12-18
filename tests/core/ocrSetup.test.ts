// Codex 5, Gemini 7, Claude 9: setting up text recognition (model download, import, engine worker) has a deadline and can be
// cancelled; a worker created for a run that is over is ended; the page deadline counts only time in the foreground.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import assets from '../../src/core/ocr/ocrAssets.json'
import { createOcrEngine, OCR_SETUP_TIMEOUT_MS, verifyModel, withTimeout, type Foreground } from '../../src/core/ocr/recognize'

/** The engine as tesseract.js 7 behaves when loading the language fails: the worker exists, the promise never settles. */
const engine = vi.hoisted(() => ({ mode: 'hang' as 'hang' | 'fail' | 'works', errorHandler: null as ((data: unknown) => void) | null }))
vi.mock('tesseract.js', () => ({
  OEM: { LSTM_ONLY: 1 },
  createWorker: async (_langs: string, _oem: number, options: { errorHandler?: (data: unknown) => void }) => {
    // Like tesseract.js: the worker is made before the first await.
    const worker = new Worker('worker.min.js')
    engine.errorHandler = options.errorHandler ?? null
    if (engine.mode === 'fail') queueMicrotask(() => options.errorHandler?.('loadLanguage failed'))
    if (engine.mode === 'works') return { recognize: async () => ({ data: { blocks: [], text: '' } }), terminate: async () => worker.terminate() }
    return new Promise(() => undefined)
  },
}))

const workers: { ended: boolean }[] = []
class FakeWorker { ended = false; constructor() { workers.push(this) } terminate() { this.ended = true } }
const model = (language: 'deu' | 'eng') => readFileSync(`node_modules/${assets.models[language].source}`)
const goodLoad = vi.fn(async (url: string) => new Response(model(url.includes('deu') ? 'deu' : 'eng')))

beforeEach(() => { workers.length = 0; engine.mode = 'hang'; vi.stubGlobal('Worker', FakeWorker) })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

test('a setup that hangs in the engine ends after its deadline, and the engine worker is ended', async () => {
  vi.useFakeTimers()
  const setup = createOcrEngine(['deu'], '/ocr/', () => undefined, { load: goodLoad })
  const said = expect(setup).rejects.toThrow(/zu lange gedauert/)
  await vi.waitFor(() => expect(workers).toHaveLength(1))
  await vi.advanceTimersByTimeAsync(OCR_SETUP_TIMEOUT_MS + 1)
  await said
  expect(workers.map(worker => worker.ended)).toEqual([true])
})

test('a deadline that passes during the download starts no engine afterwards', async () => {
  vi.useFakeTimers()
  let answer!: (response: Response) => void
  const setup = createOcrEngine(['eng'], '/ocr/', () => undefined, { load: () => new Promise<Response>(resolve => { answer = resolve }) })
  const said = expect(setup).rejects.toThrow(/zu lange gedauert/)
  await vi.advanceTimersByTimeAsync(OCR_SETUP_TIMEOUT_MS + 1)
  await said
  answer(new Response(model('eng')))
  vi.useRealTimers()
  await new Promise(resolve => setTimeout(resolve, 200))
  expect(workers).toEqual([])
})

test('an engine that fails to load its language rejects at once instead of hanging, and its worker is ended', async () => {
  engine.mode = 'fail'
  await expect(createOcrEngine(['deu'], '/ocr/', () => undefined, { load: goodLoad })).rejects.toThrow(/Texterkennung/)
  expect(workers.map(worker => worker.ended)).toEqual([true])
})

test('cancelling during the download stops at once and starts no engine', async () => {
  const controller = new AbortController()
  const setup = createOcrEngine(['deu'], '/ocr/', () => undefined, { signal: controller.signal, load: () => new Promise<Response>(() => undefined) })
  controller.abort()
  await expect(setup).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers).toEqual([])
})

test('cancelling while the engine starts ends its worker', async () => {
  const controller = new AbortController()
  const setup = createOcrEngine(['deu'], '/ocr/', () => undefined, { signal: controller.signal, load: goodLoad })
  await vi.waitFor(() => expect(workers).toHaveLength(1))
  controller.abort()
  await expect(setup).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers[0].ended).toBe(true)
})

test('the model download is cancelled with the run: the signal reaches the request', async () => {
  const controller = new AbortController(), load = vi.fn(goodLoad)
  await verifyModel('eng', '/ocr/', load, controller.signal)
  expect(load).toHaveBeenCalledWith('/ocr/lang/eng.traineddata.gz', expect.objectContaining({ cache: 'no-cache', signal: controller.signal }))
})

test('a download cut off midway gets the plain message, not a raw error', async () => {
  const cut = async () => new Response(new ReadableStream({ pull: controller => controller.error(new TypeError('network error')) }))
  await expect(verifyModel('eng', '/ocr/', cut)).rejects.toThrow(/nicht geladen/)
})

test('a page deadline counts only time in the foreground: a phone in the pocket does not use it up (Claude 9)', async () => {
  vi.useFakeTimers()
  let shown = true
  const listeners = new Set<() => void>()
  const foreground: Foreground = { shown: () => shown, watch: listener => { listeners.add(listener); return () => listeners.delete(listener) } }
  const change = (to: boolean) => { shown = to; for (const listener of listeners) listener() }
  const stop = vi.fn()
  let failed = false
  withTimeout(new Promise(() => undefined), 1000, stop, foreground).catch(() => { failed = true })
  await vi.advanceTimersByTimeAsync(600)
  change(false)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(failed).toBe(false)
  change(true)
  await vi.advanceTimersByTimeAsync(399)
  expect(failed).toBe(false)
  await vi.advanceTimersByTimeAsync(2)
  expect(failed).toBe(true)
  expect(stop).toHaveBeenCalledOnce()
  expect(listeners.size).toBe(0)
})
