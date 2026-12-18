// Core module: local text recognition (T25). Nothing here runs by itself: the engine
// starts only through createOcrEngine, and that is reached only from the dialog's button.
import { gunzipSync } from 'fflate'
import assets from './ocrAssets.json'
import { MessageError, msg, type Msg } from '../../i18n'

export type OcrLanguage = keyof typeof assets.models
export const OCR_LANGUAGES: { value: OcrLanguage[]; label: Msg }[] = [
  { value: ['deu'], label: msg('pages.ocrGerman') },
  { value: ['eng'], label: msg('pages.ocrEnglish') },
  { value: ['deu', 'eng'], label: msg('pages.ocrBoth') },
]
export const OCR_PAGE_TIMEOUT_MS = 3 * 60 * 1000
/** Download (16 MB per language on a phone connection), import and engine start together; time in the background not counted. */
export const OCR_SETUP_TIMEOUT_MS = 5 * 60 * 1000
export const UNCERTAIN_CONFIDENCE = 60

/** Displayed page points, top-left origin. */
export interface OcrWord { text: string; confidence: number; left: number; top: number; right: number; bottom: number }
export interface OcrRecognition { words: OcrWord[]; text: string }
export interface OcrEngine { recognize(image: Blob, scale: number): Promise<OcrRecognition>; terminate(): Promise<void> }

interface TesseractWord { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }
interface TesseractBlock { paragraphs?: { lines?: { words?: TesseractWord[] }[] }[] }

export function wordsFromBlocks(blocks: TesseractBlock[] | null | undefined, scale: number): OcrWord[] {
  const words: OcrWord[] = []
  for (const block of blocks ?? []) for (const paragraph of block.paragraphs ?? []) for (const line of paragraph.lines ?? []) for (const word of line.words ?? []) {
    const text = word.text.trim()
    if (!text) continue
    words.push({ text, confidence: word.confidence, left: word.bbox.x0 / scale, top: word.bbox.y0 / scale, right: word.bbox.x1 / scale, bottom: word.bbox.y1 / scale })
  }
  return words
}

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('')

/** A damaged or swapped model must never reach the engine. `signal` ends the download with the run. */
export async function verifyModel(language: OcrLanguage, baseUrl: string, load: typeof fetch = fetch, signal?: AbortSignal): Promise<void> {
  const model = assets.models[language]
  let received: Uint8Array
  // Revalidates, so a damaged copy in the HTTP cache cannot fail every later attempt.
  try {
    const response = await load(`${baseUrl}${model.target}`, { cache: 'no-cache', signal })
    if (!response.ok) throw new MessageError(msg('pages.ocrModelUnavailable'))
    // A connection cut off midway fails here, as reading the body.
    received = new Uint8Array(await response.arrayBuffer())
  } catch {
    if (signal?.aborted) throw abortError()
    throw new MessageError(msg('pages.ocrModelUnavailable'))
  }
  // Servers differ: some send the .gz as it is, others mark it as encoded and the
  // browser unpacks it on the way. The unpacked content is the same in both cases.
  let content: Uint8Array
  try { content = received[0] === 0x1f && received[1] === 0x8b ? gunzipSync(received) : received }
  catch { content = received }
  if (hex(await crypto.subtle.digest('SHA-256', new Uint8Array(content))) !== model.contentSha256)
    throw new MessageError(msg('pages.ocrModelDamaged'))
}

const abortError = () => new DOMException('cancelled', 'AbortError')

export interface OcrSetupOptions {
  /** Cancelling the run: the download stops, a starting engine worker is ended. */
  signal?: AbortSignal
  load?: typeof fetch
  foreground?: Foreground
}

/** Everything comes from this app's own address; tesseract's CDN defaults are all overridden. The whole setup has a deadline
 *  and ends with `signal`; an engine worker made for a setup that is over is ended (Codex 5, Gemini 7). */
export async function createOcrEngine(languages: OcrLanguage[], baseUrl: string, onProgress: (share: number) => void, options: OcrSetupOptions = {}): Promise<OcrEngine> {
  const { signal, load = fetch, foreground = pageForeground } = options
  if (signal?.aborted) throw abortError()
  const spawned: Worker[] = []
  let late: Promise<{ terminate(): Promise<unknown> }> | null = null, over = false
  const endAll = () => {
    over = true
    for (const worker of spawned) worker.terminate()
    void late?.then(worker => worker.terminate()).catch(() => undefined)
  }
  let cancel!: (error: unknown) => void
  const cancelled = new Promise<never>((_, reject) => { cancel = reject })
  // A worker that fails later (out of memory on a phone) ends the page it is on and every later one at once (Gemini 11).
  let fail!: (error: unknown) => void
  const failed = new Promise<never>((_, reject) => { fail = reject })
  failed.catch(() => undefined)
  // This attempt's own: the deadline, a failed model and a cancel from outside all end its downloads (Codex 9).
  const downloads = new AbortController()
  const onAbort = () => { downloads.abort(); cancel(abortError()) }
  signal?.addEventListener('abort', onAbort)
  const setup = (async () => {
    await Promise.all(languages.map(language => verifyModel(language, baseUrl, load, downloads.signal)))
    if (signal?.aborted || over) throw abortError()
    const { createWorker, OEM } = await import('tesseract.js')
    // Given up meanwhile (deadline, cancel): no engine is started for nobody.
    if (signal?.aborted || over) throw abortError()
    // tesseract.js 7 never settles createWorker when loading a language or starting fails, and hands out its worker only once
    // it has settled; the worker it makes (before its first await) is noted here so it can still be ended.
    const starting = spawning(spawned, () => createWorker(languages.join('+'), OEM.LSTM_ONLY, {
      workerPath: `${baseUrl}worker.min.js`,
      corePath: `${baseUrl}core/`,
      langPath: `${baseUrl}lang`,
      gzip: true,
      cacheMethod: 'none',
      workerBlobURL: false,
      logger: message => { if (message.status === 'recognizing text') onProgress(message.progress) },
      errorHandler: () => {
        const error = new MessageError(msg('pages.ocrEngineFailed'))
        cancel(error)
        fail(error)
      },
    }))
    late = starting
    return starting
  })()
  try {
    const worker = await withTimeout(Promise.race([setup, cancelled]), OCR_SETUP_TIMEOUT_MS, () => undefined, foreground)
    return {
      async recognize(image, scale) {
        const { data } = await Promise.race([worker.recognize(image, {}, { text: true, blocks: true }), failed])
        return { words: wordsFromBlocks(data.blocks as TesseractBlock[] | null, scale), text: data.text ?? '' }
      },
      terminate: async () => { await worker.terminate() },
    }
  } catch (error) {
    downloads.abort()
    endAll()
    throw error
  } finally {
    signal?.removeEventListener('abort', onAbort)
    // A failure the engine reports later belongs to the page (`failed`): it no longer ends the setup.
    cancelled.catch(() => undefined)
    setup.catch(() => undefined)
  }
}

/** Runs `start` and notes every worker it makes synchronously. */
function spawning<T>(spawned: Worker[], start: () => T): T {
  const Original = globalThis.Worker
  if (typeof Original !== 'function') return start()
  globalThis.Worker = new Proxy(Original, {
    construct(target, args, newTarget) {
      const worker = Reflect.construct(target, args, newTarget) as Worker
      spawned.push(worker)
      return worker
    },
  })
  try { return start() } finally { globalThis.Worker = Original }
}

/** Whether the page is shown, and when that changes: deadlines count only time in the foreground (Claude 9). */
export interface Foreground { shown(): boolean; watch(listener: () => void): () => void }
export const pageForeground: Foreground = {
  shown: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  watch: listener => {
    if (typeof document === 'undefined') return () => undefined
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  },
}

/** Ends a stuck step instead of leaving the dialog waiting forever. Only time in the foreground counts: a phone locked
 *  during recognition does not end it, the browser only pauses it. */
export function withTimeout<T>(work: Promise<T>, milliseconds: number, onTimeout: () => void, foreground: Foreground = pageForeground): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let left = milliseconds, since = 0, timer: ReturnType<typeof setTimeout> | undefined
    const pause = () => {
      if (timer === undefined) return
      clearTimeout(timer)
      timer = undefined
      left -= Date.now() - since
    }
    const run = () => {
      if (timer !== undefined) return
      since = Date.now()
      timer = setTimeout(() => {
        unwatch()
        onTimeout()
        reject(new MessageError(msg('pages.ocrTimeout')))
      }, Math.max(0, left))
    }
    const unwatch = foreground.watch(() => { if (foreground.shown()) run(); else pause() })
    if (foreground.shown()) run()
    work.then(resolve, reject).finally(() => { pause(); unwatch() })
  })
}
