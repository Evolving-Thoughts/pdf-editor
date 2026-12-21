// What the confirmation shows of a pending redaction: the first page it touches, its areas, and how many other pages follow.
// Only a view of the areas; what is redacted stays with the dry run (pendingRedactions, ADR-005).
import { pageSize, type DocumentPage } from './pages'
import type { Redaction } from './redactions'
import type { RedactionRun } from './redactionRun'

/** The fill all areas share, or `mixed` when some are black and some white. */
export type SharedFill = Redaction['fill'] | 'mixed'

export interface RedactionPreview {
  /** The page's place in the document, from 0. */
  index: number
  page: DocumentPage
  size: { width: number; height: number }
  /** The areas on that page. */
  marks: readonly Redaction[]
  /** How many other pages have areas. */
  more: number
}

export function sharedFill(marks: readonly Redaction[]): SharedFill | null {
  if (!marks.length) return null
  const first = marks[0].fill
  return marks.every(mark => mark.fill === first) ? first : 'mixed'
}

/** The areas the confirmation shows: once the dry run is done, the ones it will redact (words made whole, initials), before
 *  that and after a failure the drawn ones. */
export function shownMarks(run: RedactionRun, drawn: readonly Redaction[]): readonly Redaction[] {
  return run.phase === 'ready' ? run.result.marks : drawn
}

/** The first page in document order that has areas; areas on pages no longer in the document are not counted. */
export function redactionPreview(marks: readonly Redaction[], pages: readonly DocumentPage[]): RedactionPreview | null {
  const touched = new Set(marks.map(mark => mark.pageId))
  const affected = pages.flatMap((page, index) => touched.has(page.id) ? [{ page, index }] : [])
  if (!affected.length) return null
  const { page, index } = affected[0]
  return { index, page, size: pageSize(page), marks: marks.filter(mark => mark.pageId === page.id), more: affected.length - 1 }
}

/** The zoom that fits a page of `size` into `box` without enlarging it past 1. */
export function fitZoom(size: { width: number; height: number }, box: { width: number; height: number }): number {
  return Math.min(1, box.width / size.width, box.height / size.height)
}
