// What the field search reads of one page (T39.4), in text points of the page as it is seen: the drawn lines of a digital page,
// or the picture of a scanned one, with the page text (recognized words on a scan). Framework-free (ADR-004).
import type { PDFDocument } from 'pdf-lib'
import { pageSize, type DocumentPage } from '../pages'
import type { PageText } from '../textCache'
import type { Gray } from '../scan/raster'
import { pageSegments, type Segment } from './vectors'
import { maskFromLines, maskFromPicture, suggestFields, type Line, type Rect, type Suggestion } from './detect'

/** A point of the page's source (user space, y up) on the page as seen, in text points (origin top left, y down). */
export function textPointOf(page: DocumentPage, sx: number, sy: number) {
  const b = page.box, u = page.unit, size = pageSize(page)
  const x = (sx - b.x) * u, y = (sy - b.y) * u, w = b.width * u, h = b.height * u
  const shown = page.rotation === 90 ? { x: y, y: w - x } : page.rotation === 180 ? { x: w - x, y: h - y } : page.rotation === 270 ? { x: h - y, y: x } : { x, y }
  return { x: shown.x, y: size.height - shown.y }
}

export function linesOf(page: DocumentPage, segments: readonly Segment[]): Line[] {
  return segments.map(segment => {
    const a = textPointOf(page, segment.x0, segment.y0), b = textPointOf(page, segment.x1, segment.y1)
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y, width: segment.width * page.unit }
  })
}

const wordsOf = (text: PageText) => text.words.map(word => ({ text: word.text, left: word.left, top: word.top, right: word.right, bottom: word.bottom }))
const fillsOf = (text: PageText) => text.lines.map(line => ({ left: line.left, top: line.top, right: line.right, bottom: line.bottom, baseline: line.baseline ?? line.bottom }))

/** A digital page: its drawn lines from `source` (the document the page comes from, already read). */
export async function suggestForDigitalPage(page: DocumentPage, source: PDFDocument, text: PageText, avoid: readonly Rect[]): Promise<Suggestion[]> {
  const size = pageSize(page)
  const mask = maskFromLines(linesOf(page, await pageSegments(source, page.sourceIndex)), size)
  return suggestFields({ size, mask, words: wordsOf(text), fills: fillsOf(text), avoid })
}

/** A scanned page: its picture as rendered (`picture` covers the page as seen; `scale` pixels per point) and its recognized words. */
export function suggestForPicture(page: DocumentPage, picture: Gray, text: PageText, avoid: readonly Rect[]): Suggestion[] {
  const size = pageSize(page)
  const mask = maskFromPicture(picture, picture.width / size.width)
  return suggestFields({ size, mask, words: wordsOf(text), fills: fillsOf(text), avoid })
}
