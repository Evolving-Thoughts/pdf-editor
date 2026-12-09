// What every kind of page object is in space (T32.2): its box, how it moves while staying on its page, and whether it may
// change pages. One place for all kinds, foil and pending areas alike; framework-free (ADR-004).
import { isComment, isImage, isMarker, isShape, isStroke, isTextbox, type Overlay, type Stroke, type StrokePoint, type Textbox } from './model'
import type { Redaction } from './redactions'
import { moveRedaction } from './redactions'
import { imageBounds, imageGeometry, moveImage, type Bounds } from './images/geometry'
import { moveShape, shapeGeometry } from './shapes'
import { COMMENT_PIN_SIZE, moveComment } from './comments'
import { strokeBox } from './foil'
import { pageRectOf, type PageRect } from './rects'

export interface Step { dx: number; dy: number }

/** The layer an object lies on: the foil, or the pending redaction areas (CONTEXT.md). */
export type ObjectLayer = 'overlay' | 'redaction'

const clamp = (value: number, high: number) => Math.max(0, Math.min(high, value))

/** The text can run past the page; its anchor stays on it. */
export function moveTextbox(box: { x: number; y: number }, dx: number, dy: number, page: Bounds) {
  return { x: clamp(box.x + dx, page.width), y: clamp(box.y + dy, page.height) }
}

/** As far as the outline stays on the page; a line already over the edge does not go further out. Its clips are in page points and go along. */
function moveStroke(stroke: Stroke, { dx, dy }: Step, page: Bounds): Stroke {
  if (!stroke.points.length) return stroke
  const box = strokeBox(stroke)
  const along = (want: number, start: number, size: number, room: number) =>
    Math.min(Math.max(want, Math.min(0, -start)), Math.max(0, room - start - size))
  const x = along(dx, box.left, box.right - box.left, page.width), y = along(dy, box.bottom, box.top - box.bottom, page.height)
  const shift = (point: StrokePoint) => ({ x: point.x + x, y: point.y + y })
  return { ...stroke, points: stroke.points.map(shift), ...(stroke.clips ? { clips: stroke.clips.map(polygon => polygon.map(shift)) } : {}) }
}

/** An overlay moved by a step, kept on its page like a move by hand. */
export function moveOverlay(overlay: Overlay, step: Step, page: Bounds): Overlay {
  const { dx, dy } = step
  if (isStroke(overlay)) return moveStroke(overlay, step, page)
  if (isImage(overlay)) return { ...overlay, ...moveImage(imageGeometry(overlay), dx, dy, page) }
  if (isShape(overlay)) return { ...overlay, ...moveShape(shapeGeometry(overlay), dx, dy, page) }
  if (isComment(overlay)) return { ...overlay, ...moveComment(overlay, dx, dy, page) }
  if (isTextbox(overlay)) return { ...overlay, ...moveTextbox(overlay, dx, dy, page) }
  return overlay
}

/** A pending area moved by a step, kept on its page. */
export const moveMark = (mark: Redaction, { dx, dy }: Step, page: Bounds): Redaction => moveRedaction(mark, dx, dy, page)

/** Where a textbox's text reaches, estimated from its font size when the view has not measured it. */
function textboxBox(box: Textbox): PageRect {
  const lines = box.text.split('\n')
  const width = Math.max(1, ...lines.map(line => line.length)) * box.fontSize * 0.55
  return { left: box.x, right: box.x + width, top: box.y + box.fontSize * 0.8, bottom: box.y - box.fontSize * (0.25 + 1.2 * (lines.length - 1)) }
}

/** The box an overlay covers on its page. `measured`: boxes the view knows better (a textbox's text). */
export function overlayBox(overlay: Overlay, measured?: ReadonlyMap<string, PageRect>): PageRect {
  const known = measured?.get(overlay.id)
  if (known) return known
  if (isStroke(overlay)) return strokeBox(overlay)
  if (isImage(overlay) || isShape(overlay)) return imageBounds({ ...overlay, lockAspectRatio: false })
  if (isComment(overlay)) return { left: overlay.x, top: overlay.y, right: overlay.x + COMMENT_PIN_SIZE, bottom: overlay.y - COMMENT_PIN_SIZE }
  return textboxBox(overlay as Textbox)
}

/** The box of a pending area. */
export const markBox = (mark: Redaction): PageRect => pageRectOf(mark)

/** Textmarker lines belong to the text under them and page labels to their page; everything else on the foil may change pages. */
export const overlayChangesPage = (overlay: Overlay) => !isMarker(overlay) && !(isTextbox(overlay) && (overlay.label || overlay.labelGroup))

/** An area tied to text stays on its page like the Textmarker; one drawn by hand (or of unknown origin, older drafts) may go (V2). */
export const markChangesPage = (mark: Redaction) => mark.origin !== 'text'
