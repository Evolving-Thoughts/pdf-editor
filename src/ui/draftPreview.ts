import type { PdfHandle } from '../core/pdf/loadPdf'
import type { DocumentPage } from '../core/pages'

/** Width of the picture in pixels: twice the 40 px sheet in „Zuletzt bearbeitet“, sharp on a HiDPI screen, a few KB as JPEG. */
const PREVIEW_PIXELS = 80

/** What the first page shows: its source page, crop, turn and whether it was redacted. A change of these draws it anew. */
export function previewKey(pages: readonly DocumentPage[] | undefined): string {
  const first = pages?.[0]
  if (!first) return 'plain'
  const { sourceId, sourceIndex, box, rotation, redacted } = first
  return JSON.stringify([sourceId, sourceIndex, box.x, box.y, box.width, box.height, rotation, !!redacted])
}

/** The first page for „Zuletzt bearbeitet“: what names it (`key`) and how to draw it (`make`), both of the shown document.
 *  None while the viewer still shows other pages (undo or redo of a page change): the next save after they show draws it. */
export function previewSource(session: { pdf: PdfHandle | null; pagesStale: boolean }, pages: readonly DocumentPage[] | undefined) {
  const pdf = session.pdf
  return pdf && !session.pagesStale ? { key: previewKey(pages), make: () => firstPagePreview(pdf) } : null
}

/** A small JPEG of the shown document's first page, on white paper, as a data URL. */
export async function firstPagePreview(pdf: PdfHandle): Promise<string | null> {
  if (pdf.pageCount < 1) return null
  const size = await pdf.getPageSize(1)
  const drawn = document.createElement('canvas'), paper = document.createElement('canvas')
  try {
    await pdf.renderPage(1, drawn, PREVIEW_PIXELS / size.width / (window.devicePixelRatio || 1))
    paper.width = drawn.width
    paper.height = drawn.height
    const context = paper.getContext('2d')
    if (!context) return null
    context.fillStyle = '#fff'
    context.fillRect(0, 0, paper.width, paper.height)
    context.drawImage(drawn, 0, 0)
    return paper.toDataURL('image/jpeg', 0.7)
  } finally {
    drawn.width = drawn.height = paper.width = paper.height = 1
  }
}
