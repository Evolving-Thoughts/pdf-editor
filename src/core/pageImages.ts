// Pages as pictures (T39.11): the finished export, rendered page by page to PNG or JPG, several pages packed into one ZIP.
// The pictures are always drawn from the export PDF itself, made behind the same export clearance as every other export, so a
// pending redaction can never end up as a mere box over readable text. Framework-free (ADR-004): the renderer is a port.
import { zipSync } from 'fflate'
import { checkExportAbort } from './pdf/compressPdf'
import type { ExportFile } from './exportDelivery'
import type { DocumentSnapshot } from './pdf/documentOutput'
import type { ExportRequest } from './pdf/exportPipeline'
import { MessageError, msg } from '../i18n'

export type PageImageFormat = 'png' | 'jpeg'
export const IMAGE_FORMATS: Record<PageImageFormat, { type: string; extension: string; quality?: number }> = {
  png: { type: 'image/png', extension: 'png' },
  jpeg: { type: 'image/jpeg', extension: 'jpg', quality: 0.92 },
}
/** Screen, ordinary print, fine print. */
export const IMAGE_DPI = [72, 150, 300] as const
/** Canvas limits that hold in every current browser (Safari is the strictest). */
export const MAX_IMAGE_PIXELS = 16_000_000
export const MAX_IMAGE_EDGE = 8192
/** All pictures of one export together, in encoded bytes. They and the ZIP made of them are in memory at once, so twice this
 *  must fit into a phone's tab (Codex review 11). Over it the export stops and says so; no page is left out in silence. */
export const MAX_IMAGES_BYTES = 150_000_000

export interface PageImageOptions {
  /** 0-based page indexes in order; empty means all pages. */
  pages: readonly number[]
  format: PageImageFormat
  dpi: number
  /** With the foil (everything the person added) or the pages without it. Applied redactions are page content either way. */
  foil: boolean
}

/** A page as the renderer sees it: its size in points as shown (turned and cropped). */
export interface RasterDocument {
  readonly pageCount: number
  pageSize(index: number): Promise<{ width: number; height: number }>
  /** Renders page `index` (0-based) at `scale` pixels per point into an encoded picture. */
  render(index: number, scale: number, format: PageImageFormat, signal?: AbortSignal): Promise<Uint8Array>
  close(): Promise<void>
}
export type PageRasterizer = (pdf: Uint8Array) => Promise<RasterDocument>

/** The pixel size a page gets at `dpi`, scaled down only when it would exceed what a browser canvas can hold. */
export function imageSize(page: { width: number; height: number }, dpi: number) {
  const wanted = dpi / 72
  const scale = Math.min(wanted, MAX_IMAGE_EDGE / page.width, MAX_IMAGE_EDGE / page.height, Math.sqrt(MAX_IMAGE_PIXELS / page.width / page.height))
  return { scale, width: Math.max(1, Math.round(page.width * scale)), height: Math.max(1, Math.round(page.height * scale)), reduced: scale < wanted }
}

/** „1, 3-5“ as 0-based indexes in the typed order without repeats; null when a part is no page of the document. */
export function parsePageList(text: string, count: number): number[] | null {
  const parts = text.split(/[,;]/).map(part => part.trim()).filter(Boolean)
  if (!parts.length) return null
  const pages: number[] = []
  for (const part of parts) {
    const range = /^(\d+)\s*[-–]\s*(\d+)$/.exec(part), single = /^\d+$/.test(part) ? Number(part) : null
    const [from, to] = range ? [Number(range[1]), Number(range[2])] : single !== null ? [single, single] : [NaN, NaN]
    if (!(from >= 1 && to >= from && to <= count)) return null
    for (let page = from; page <= to; page++) if (!pages.includes(page - 1)) pages.push(page - 1)
  }
  return pages
}

export interface ImageNames {
  /** One picture: the file name for page `number` (1-based). */
  page: (number: number, extension: string) => string
  /** Several pictures: the ZIP's name. */
  zip: string
}

export interface PageImagesProgress { done: number; total: number }

/** Renders the chosen pages of the export PDF and hands back one file: a single picture, or a ZIP of all of them. */
export async function renderPageImages(
  pdf: Uint8Array,
  options: PageImageOptions,
  rasterize: PageRasterizer,
  names: ImageNames,
  { signal, onProgress, budget = MAX_IMAGES_BYTES }: { signal?: AbortSignal; onProgress?: (progress: PageImagesProgress) => void; budget?: number } = {},
): Promise<ExportFile> {
  checkExportAbort(signal)
  if (!IMAGE_FORMATS[options.format] || !(options.dpi > 0)) throw new Error('Ungültige Bildeinstellungen.')
  const document = await rasterize(pdf)
  try {
    const indexes = options.pages.length ? [...options.pages] : Array.from({ length: document.pageCount }, (_, index) => index)
    if (indexes.some(index => !Number.isInteger(index) || index < 0 || index >= document.pageCount)) throw new MessageError(msg('pages.imagePagesInvalid'))
    const { extension, type } = IMAGE_FORMATS[options.format]
    const files: { name: string; bytes: Uint8Array }[] = []
    let total = 0
    for (const [done, index] of indexes.entries()) {
      checkExportAbort(signal)
      onProgress?.({ done, total: indexes.length })
      const { scale } = imageSize(await document.pageSize(index), options.dpi)
      const bytes = await document.render(index, scale, options.format, signal)
      total += bytes.length
      if (total > budget) { files.length = 0; throw new MessageError(msg('pages.imagesTooLarge')) }
      files.push({ name: names.page(index + 1, extension), bytes })
    }
    checkExportAbort(signal)
    onProgress?.({ done: indexes.length, total: indexes.length })
    if (files.length === 1) return { ...files[0], type }
    // Pictures are compressed already: stored, not deflated again.
    const zip = zipSync(Object.fromEntries(files.map(file => [file.name, [file.bytes, { level: 0 }]])))
    return { bytes: zip, name: names.zip, type: 'application/zip' }
  } finally {
    await document.close()
  }
}

/** From the document to the pictures. Pending redactions are refused here too, not only by the locked export button: they are
 *  no content removal yet, and a picture of the page would show the text under a box. The pictures come from the export PDF. */
export async function pageImagesOf(
  snapshot: DocumentSnapshot,
  options: PageImageOptions,
  ports: { exportPdf: (request: ExportRequest, signal?: AbortSignal) => Promise<Uint8Array>; rasterize: PageRasterizer },
  names: ImageNames,
  run: { signal?: AbortSignal; onProgress?: (progress: PageImagesProgress) => void } = {},
): Promise<ExportFile> {
  if (snapshot.state.redactions?.length) throw new MessageError(msg('export.redactionsPending'))
  const pdf = await ports.exportPdf({ ...snapshot, size: { mode: 'none' }, foil: options.foil }, run.signal)
  return renderPageImages(pdf, options, ports.rasterize, names, run)
}
