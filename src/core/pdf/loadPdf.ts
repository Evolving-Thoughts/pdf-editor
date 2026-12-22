// Core module: load, render and release PDFs (PDF.js).
// The UI only ever talks to the PdfHandle, never to pdfjs-dist directly
// (core/UI boundary, ADR-004).
import { AnnotationMode, getDocument, GlobalWorkerOptions, normalizeUnicode, OPS, PDFWorker, TextLayer } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Redaction } from '../redactions'
import { MAX_RENDER_PIXELS, renderPlan, validatePageSize } from './renderBudget'
import { RenderQueue } from './renderQueue'
import { MessageError, msg } from '../../i18n'
import { appPartMissing, APP_PART_WAIT_MS } from './appPart'
import type { SearchFragment } from '../search'
import { maskRects } from './rasterMask'
import { glyphPlaces } from './glyphPlaces'
import { replacementsFor, searchFragments, type Replacement } from './pageText'
import { IMAGE_FORMATS, type PageRasterizer } from '../pageImages'

GlobalWorkerOptions.workerSrc = workerUrl
const OCR_DPI = 300

export interface PageSize {
  width: number
  height: number
}
export interface SourcePageGeometry extends PageSize {
  /** Source-PDF user space to the page drawn plain (`renderPage` with `'plain'`): unturned, unscaled by UserUnit, from its CropBox corner. */
  sourceTransform: number[]
  /** Source-PDF user space to the page as PDF.js shows it at scale 1 (with /Rotate and UserUnit), as `getSearchText` measures. */
  shownTransform: number[]
}

export interface RasterizedPage { png: Uint8Array; replacements: Replacement[] }
export interface PdfHandle {
  readonly fileName: string
  readonly pageCount: number
  /** Renders a page (1-based) into the canvas. Per canvas in order; all canvases share a parallelism limit. */
  renderPage(pageNumber: number, canvas: HTMLCanvasElement, zoom: number, signal?: AbortSignal, view?: 'plain'): Promise<void>
  /** Page size in PDF points (1-based page number), cached after first call. */
  getPageSize(pageNumber: number): Promise<PageSize>
  /** Opt-in source mapping; keep the existing size-only contract unchanged. */
  getPageGeometry(pageNumber: number): Promise<SourcePageGeometry>
  /** Fills the container with transparent, selectable spans over the page (`data-fragment`: index into `getSearchText`). Says whether the page has text. */
  renderTextLayer(pageNumber: number, container: HTMLElement, zoom: number, signal: AbortSignal): Promise<boolean>
  /** Text and geometry from PDF.js; raster/image pages return no text. `asMeasured`: only as PDF.js measures it, without the glyphs drawn. */
  getSearchText(pageNumber: number, asMeasured?: boolean): Promise<SearchFragment[]>
  /** The displayed page as a picture for text recognition. `scale` is pixels per page point. */
  renderForOcr(pageNumber: number): Promise<{ image: Blob; scale: number }>
  /** Lossless 300-dpi pixels with outward-rounded opaque masks; never returns source content. */
  rasterizePage(pageNumber:number, marks:Redaction[]):Promise<RasterizedPage>
  /** Starting values for an empty replacement textbox per white area, from the page text under it. */
  suggestReplacements(pageNumber: number, marks: Redaction[]): Promise<Replacement[]>
  /** Releases worker resources; call when switching or closing documents. */
  destroy(): Promise<void>
}

/** Served from public/pdfjs (scripts/copy-pdfjs-assets.mjs): without them JBIG2 and JPEG 2000 images (scans) stay blank, and fonts that are not embedded fall back to a guess. */
const PDFJS_BASE = `${import.meta.env.BASE_URL}pdfjs/`
export const PDFJS_ASSETS = {
  wasmUrl: `${PDFJS_BASE}wasm/`,
  cMapUrl: `${PDFJS_BASE}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${PDFJS_BASE}standard_fonts/`,
  iccUrl: `${PDFJS_BASE}iccs/`,
}

/** A PDF.js worker of its own for each document (Claude 7). PDF.js, when its worker fails to load once, falls back to running in
 *  the page and remembers a failed fallback for good: every later PDF would then read as damaged until the page is reloaded.
 *  This one fails alone, is said as a missing part of the app, and the next opening tries a new one. Its start has a deadline
 *  (a stalled request on a first visit, Claude r3 3) and ends when the opening is cancelled. */
async function ownWorker(signal?: AbortSignal): Promise<{ worker: PDFWorker; end(): void } | null> {
  // Without workers (tests in Node) PDF.js runs in the process, as before.
  if (typeof Worker === 'undefined') return null
  signal?.throwIfAborted()
  let script: Worker
  try { script = new Worker(workerUrl, { type: 'module' }) } catch (problem) { throw appPartMissing(problem) }
  try {
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        script.removeEventListener('message', ready)
        script.removeEventListener('error', failed)
        signal?.removeEventListener('abort', cancelled)
      }
      const ready = (event: MessageEvent) => { if (event.data?.action === 'ready') { done(); resolve() } }
      const failed = (event: Event) => { event.preventDefault(); done(); reject(appPartMissing()) }
      const cancelled = () => { done(); reject(signal!.reason) }
      const timer = setTimeout(() => { done(); reject(appPartMissing()) }, APP_PART_WAIT_MS)
      script.addEventListener('message', ready)
      script.addEventListener('error', failed)
      signal?.addEventListener('abort', cancelled)
    })
    return { worker: PDFWorker.create({ port: script }), end: () => script.terminate() }
  } catch (problem) {
    script.terminate()
    throw problem
  }
}

/** Opens the bytes in PDF.js with a worker of their own; `close` ends both. Cancelling ends the opening at any point. */
async function openDocument(bytes: Uint8Array, signal?: AbortSignal) {
  const own = await ownWorker(signal)
  // getDocument transfers the buffer to the worker, which detaches it —
  // so PDF.js gets a copy and the original stays usable for export.
  const task = getDocument({ data: bytes.slice(), ...PDFJS_ASSETS, ...(own ? { worker: own.worker } : {}) })
  const close = async () => {
    try { await task.destroy() } finally {
      own?.worker.destroy()
      own?.end()
    }
  }
  let cancelled = () => {}
  try {
    const pdfDocument = await Promise.race([task.promise, new Promise<never>((_, reject) => {
      cancelled = () => reject(signal!.reason)
      if (signal?.aborted) cancelled()
      else signal?.addEventListener('abort', cancelled, { once: true })
    })])
    return { pdfDocument, close }
  } catch (problem) {
    await close().catch(() => undefined)
    throw problem
  } finally {
    signal?.removeEventListener('abort', cancelled)
  }
}

export async function loadPdf(fileName: string, bytes: Uint8Array, signal?: AbortSignal): Promise<PdfHandle> {
  const { pdfDocument, close } = await openDocument(bytes, signal)

  // Per-canvas promise chain: PDF.js throws when a canvas is rendered
  // concurrently, and cancel-then-register leaves a race window across the
  // getPage await (triggered e.g. by StrictMode double effects). Registering
  // the chain synchronously serializes all renders on the same canvas.
  // Offscreen thumbnails unmount their canvases; do not retain those canvases here.
  const renderQueues = new WeakMap<HTMLCanvasElement, Promise<void>>()
  const sizeCache = new Map<number, PageSize>()
  const queue = new RenderQueue()

  return {
    fileName,
    pageCount: pdfDocument.numPages,

    renderPage(pageNumber, canvas, zoom, signal, view) {
      canvas.dataset.renderState = 'loading'
      const queued = renderQueues.get(canvas) ?? Promise.resolve()
      const run = queued.catch(() => undefined).then(() => queue.run(async active => {
        const page = await pdfDocument.getPage(pageNumber)
        // Plain: unturned and without UserUnit, as „Text ändern“ works on the source (T38).
        const plain = view === 'plain' ? { unit: 1 / (page.userUnit || 1), rotation: 0 } : { unit: 1, rotation: undefined }
        const base = page.getViewport({ scale: plain.unit, rotation: plain.rotation })
        const plan = renderPlan(base.width, base.height, zoom, window.devicePixelRatio ?? 1)
        const viewport = page.getViewport({ scale: plan.scale * plain.unit, rotation: plain.rotation })
        canvas.width = Math.max(1, Math.floor(viewport.width + 1e-6))
        canvas.height = Math.max(1, Math.floor(viewport.height + 1e-6))
        canvas.style.width = `${Math.floor(plan.cssWidth + 1e-6)}px`
        canvas.style.height = `${Math.floor(plan.cssHeight + 1e-6)}px`
        const task = page.render({ canvas, viewport })
        const cancel = () => task.cancel()
        if (active.aborted) cancel()
        active.addEventListener('abort', cancel, { once: true })
        try { await task.promise } finally { active.removeEventListener('abort', cancel) }
        if (renderQueues.get(canvas) === run) canvas.dataset.renderState = 'ready'
      }, signal))
      renderQueues.set(canvas, run)
      return run
    },


    renderForOcr: pageNumber => queue.run(async () => {
      const page = await pdfDocument.getPage(pageNumber)
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(OCR_DPI / 72, Math.sqrt(MAX_RENDER_PIXELS / base.width / base.height))
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      try {
        await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise
        const image = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new MessageError(msg('pages.ocrPrepareFailed'))), 'image/png'))
        return { image, scale }
      } finally { canvas.width = 1; canvas.height = 1; page.cleanup() }
    }),

    async renderTextLayer(pageNumber, container, zoom, signal) {
      const page = await pdfDocument.getPage(pageNumber)
      if (signal.aborted) return false
      const viewport = page.getViewport({ scale: zoom })
      const content = await page.getTextContent()
      if (signal.aborted) return false
      container.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit))
      const layer = new TextLayer({ textContentSource: content, container, viewport })
      const cancel = () => layer.cancel()
      signal.addEventListener('abort', cancel, { once: true })
      try { await layer.render() } finally { signal.removeEventListener('abort', cancel) }
      // Each span names its search fragment (the same non-empty text items), so a selection maps to text geometry.
      let fragment = 0
      layer.textDivs.forEach((div, index) => { if (layer.textContentItemsStr[index]) div.dataset.fragment = String(fragment++) })
      return content.items.some(item => 'str' in item && item.str.trim().length > 0)
    },

    async getPageSize(pageNumber) {
      const cached = sizeCache.get(pageNumber)
      if (cached) return cached
      const page = await pdfDocument.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 1 })
      validatePageSize(viewport.width, viewport.height)
      const size = { width: viewport.width, height: viewport.height }
      sizeCache.set(pageNumber, size)
      return size
    },

    async getPageGeometry(pageNumber) {
      const page = await pdfDocument.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 1 / (page.userUnit || 1), rotation: 0 })
      validatePageSize(viewport.width, viewport.height)
      return { width: viewport.width, height: viewport.height, sourceTransform: [...viewport.transform], shownTransform: [...page.getViewport({ scale: 1 }).transform] }
    },

    async getSearchText(pageNumber, asMeasured = false) {
      const page = await pdfDocument.getPage(pageNumber)
      const viewport = page.getViewport({scale:1})
      // The text as pdf.js and the text layer give it; a second reading as drawn only says where one glyph was a ligature.
      const [content, drawn] = await Promise.all([page.getTextContent(), page.getTextContent({ disableNormalization: true })])
      const context = document.createElement('canvas').getContext('2d')
      // Where each character starts, from the glyphs as drawn; what cannot be read there stays an estimate.
      const places = asMeasured || !content.items.some(item => 'str' in item && item.str.trim()) ? undefined
        : await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE }).then(list => glyphPlaces(content, list, OPS, normalizeUnicode), () => undefined)
      // The list also holds the page's pictures: not to be kept for every page of a long document.
      page.cleanup()
      return searchFragments(content, viewport, context ? (font, text) => { context.font = font; return context.measureText(text).width } : undefined, { content: drawn, normalize: normalizeUnicode, places })
    },

    async suggestReplacements(pageNumber, marks) {
      const page = await pdfDocument.getPage(pageNumber)
      return replacementsFor(await page.getTextContent(), page.getViewport({ scale: 1 }), page.userUnit, marks)
    },

    /** Without marks: a page that becomes an image only for another page's sake. */
    async rasterizePage(pageNumber, marks) {
      const page=await pdfDocument.getPage(pageNumber),view=page.getViewport({scale:1}),scale=300/72
      const viewport=page.getViewport({scale}),width=Math.ceil(viewport.width),height=Math.ceil(viewport.height)
      if(!Number.isFinite(width*height)||width*height>32_000_000)throw new MessageError(msg('pages.rasterTooLarge'))
      if(marks.some(mark=>![mark.x,mark.y,mark.width,mark.height].every(Number.isFinite)||mark.x<0||mark.y<0||mark.width<2||mark.height<2||mark.x+mark.width>view.width+1e-6||mark.y+mark.height>view.height+1e-6||!['black','white'].includes(mark.fill)))throw new MessageError(msg('pages.badRedactionArea'))
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
      const context=canvas.getContext('2d',{alpha:false})
      if(!context)throw new MessageError(msg('pages.rasterFailed'))
      try {
        await page.render({canvas,viewport,background:'rgb(255,255,255)'}).promise
        // Masks must be opaque regardless of the renderer's last graphics state.
        context.setTransform(1,0,0,1,0,0);context.globalAlpha=1;context.globalCompositeOperation='source-over';context.filter='none';context.shadowBlur=0;context.shadowColor='transparent'
        for(const px of maskRects(marks,view,{width,height})) {
          context.fillStyle=px.fill==='white'?'#ffffff':'#000000';context.fillRect(px.left,px.top,px.width,px.height)
        }
        const replacements=marks.some(mark=>mark.fill==='white')?replacementsFor(await page.getTextContent(),view,page.userUnit,marks):[]
        const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new MessageError(msg('pages.rasterSaveFailed'))),'image/png'))
        return {png:new Uint8Array(await blob.arrayBuffer()),replacements}
      } finally {canvas.width=1;canvas.height=1;page.cleanup()}
    },

    destroy() {
      queue.clear()
      return close()
    },
  }
}

/** The export PDF as pictures (T39.11): one page at a time, white paper, encoded by the browser. */
export const rasterizeExport: PageRasterizer = async (pdf) => {
  const { pdfDocument, close } = await openDocument(pdf)
  return {
    pageCount: pdfDocument.numPages,
    async pageSize(index) {
      const viewport = (await pdfDocument.getPage(index + 1)).getViewport({ scale: 1 })
      return { width: viewport.width, height: viewport.height }
    },
    async render(index, scale, format, signal) {
      const page = await pdfDocument.getPage(index + 1)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      try {
        const rendering = page.render({ canvas, viewport, background: 'rgb(255,255,255)' })
        const cancel = () => rendering.cancel()
        signal?.addEventListener('abort', cancel, { once: true })
        try { await rendering.promise } finally { signal?.removeEventListener('abort', cancel) }
        const { type, quality } = IMAGE_FORMATS[format]
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new MessageError(msg('pages.imageRenderFailed'))), type, quality))
        return new Uint8Array(await blob.arrayBuffer())
      } finally { canvas.width = 1; canvas.height = 1; page.cleanup() }
    },
    close,
  }
}
