// Comments: notes pinned to a page point. Framework-free; edits go through overlay commands (ADR-002).
import type { Bounds } from './images/geometry'
import { createId, isComment, type CommentOverlay, type EditorState, type Overlay, type StrokePoint } from './model'
import type { Redaction } from './redactions'
import { msg, say, type Locale, type Msg } from '../i18n'

/** Edge length of the pin in page points; its top-left corner is the comment point. */
export const COMMENT_PIN_SIZE = 20

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

/** Keeps the whole pin on the page. */
export function placeComment(point: StrokePoint, page: Bounds): StrokePoint {
  return {
    x: clamp(point.x, 0, Math.max(0, page.width - COMMENT_PIN_SIZE)),
    y: clamp(point.y, Math.min(page.height, COMMENT_PIN_SIZE), page.height),
  }
}

export function createComment(pageId: string, point: StrokePoint, page: Bounds, now = Date.now(), id = createId()): CommentOverlay {
  return { kind: 'comment', id, pageId, ...placeComment(point, page), note: '', createdAt: now }
}

export function moveComment(comment: StrokePoint, dx: number, dy: number, page: Bounds): StrokePoint {
  return placeComment({ x: comment.x + dx, y: comment.y + dy }, page)
}

/** Comments in reading order: by page, then top to bottom, then left to right. */
export function documentComments(state: Pick<EditorState, 'overlays' | 'pages'>): CommentOverlay[] {
  const order = new Map((state.pages ?? []).map((page, index) => [page.id, index]))
  return state.overlays.filter((overlay: Overlay): overlay is CommentOverlay => isComment(overlay) && order.has(overlay.pageId))
    .sort((a, b) => order.get(a.pageId)! - order.get(b.pageId)! || b.y - a.y || a.x - b.x)
}

/** First line, shortened for the list. */
export function commentExcerpt(note: string, length = 80): string {
  const line = note.trim().split('\n')[0] ?? ''
  return line.length > length ? `${line.slice(0, length - 1)}…` : line
}

/** Length of a note's start where a comment is named in a sentence. */
const LABEL_EXCERPT = 24
/** A comment as a sentence names it: „Kommentar #2 „Bitte prüfen…““, or „Kommentar #2“ without text. */
export function commentName(number: number, note: string): Msg {
  const start = labelExcerpt(note)
  return start ? msg('objects.commentQuoted', number, start) : msg('objects.comment', number)
}
/** `commentName` said, for sentences still built as strings. */
export const commentLabel = (number: number, note: string, locale?: Locale): string => say(commentName(number, note), locale)
/** The start of a text as a sentence quotes it: its first line, at most a few words. */
export function labelExcerpt(text: string): string {
  const line = text.trim().split('\n')[0]?.trim() ?? ''
  return line.length > LABEL_EXCERPT ? `${line.slice(0, LABEL_EXCERPT - 1).trimEnd()}…` : line
}

/** A box in page points, y up (the pin's and its note's). */
type PointBox = { x: number; y: number; width: number; height: number }

/** The note beside a pin, as the page shows it at 100 %: its widest first line and its height, in page points. */
const NOTE_GAP = 4, NOTE_MAX_WIDTH = 200, NOTE_HEIGHT = 24

/** Near the right edge the note hangs to the left of its pin. */
export const commentNoteSide = (x: number, pageWidth: number): 'left' | 'right' => x > pageWidth * .6 ? 'left' : 'right'

const pinPointBox = (comment: CommentOverlay): PointBox => ({ x: comment.x, y: comment.y - COMMENT_PIN_SIZE, width: COMMENT_PIN_SIZE, height: COMMENT_PIN_SIZE })
const notePointBox = (comment: CommentOverlay, page: Bounds): PointBox | null => {
  if (!comment.note.trim()) return null
  const x = commentNoteSide(comment.x, page.width) === 'left' ? comment.x - NOTE_GAP - NOTE_MAX_WIDTH : comment.x + COMMENT_PIN_SIZE + NOTE_GAP
  return { x, y: comment.y - NOTE_HEIGHT, width: NOTE_MAX_WIDTH, height: NOTE_HEIGHT }
}
const overlaps = (a: PointBox, b: PointBox) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

export const touchedAreas = (comment: CommentOverlay, marks: readonly Redaction[], page: Bounds) => {
  const boxes = [pinPointBox(comment), notePointBox(comment, page)].filter((box): box is PointBox => !!box)
  return marks.filter(mark => mark.pageId === comment.pageId && boxes.some(box => overlaps(box, mark)))
}

/** Whether the comment's pin or its note reaches into an area on its page: then it would tell what was blacked out. */
export function commentInRedaction(comment: CommentOverlay, marks: readonly Redaction[], page: Bounds): boolean {
  return touchedAreas(comment, marks, page).length > 0
}
