// Phone zoom while a paragraph of „Text ändern“ is open — no React, no PDF libraries.
import { clampZoom } from './viewerState'

/** Before the first paragraph opened, or after the zoom was taken back (or changed by hand). */
export type ParagraphZoom =
  | { kind: 'free' }
  /** `zoom` was set for the open paragraph; `before` is what closing gives back. */
  | { kind: 'zoomed'; before: number; zoom: number }

export const NOT_ZOOMED: ParagraphZoom = { kind: 'free' }
/** Room beside the paragraph on each side, in points, so its frame stays visible. */
const MARGIN = 6
const same = (a: number, b: number) => Math.abs(a - b) < .005

/** The zoom at which a paragraph `width` points wide fills `available` pixels; null without room. */
export function paragraphWidthZoom(available: number, width: number): number | null {
  if (available <= 0 || width <= 0) return null
  return clampZoom(Math.floor((available / (width + 2 * MARGIN)) * 100) / 100)
}

/** A paragraph opens at `current` zoom: zoom in to `target`, never below the zoom from before the first paragraph. */
export function openParagraph(state: ParagraphZoom, current: number, target: number | null): { state: ParagraphZoom; zoom: number } {
  // Changed by hand while a paragraph was open: that zoom is the user's.
  if (state.kind === 'zoomed' && !same(current, state.zoom)) return { state: NOT_ZOOMED, zoom: current }
  const base = state.kind === 'zoomed' ? state.before : current
  if (target === null || target <= base || same(target, base)) return { state: NOT_ZOOMED, zoom: base }
  return { state: { kind: 'zoomed', before: base, zoom: target }, zoom: target }
}

/** The paragraph closed: back to the zoom from before, unless it was changed by hand meanwhile. */
export function closeParagraph(state: ParagraphZoom, current: number): { state: ParagraphZoom; zoom: number } {
  return { state: NOT_ZOOMED, zoom: state.kind === 'zoomed' && same(current, state.zoom) ? state.before : current }
}

/** The size, in CSS pixels, the text of an opened paragraph is shown at most: the browser's reading size. */
export const READING_SIZE = 16
/** The zoom at which text of `size` points is shown at reading size. */
export const readingZoom = (size: number): number => clampZoom(Math.floor((READING_SIZE / size) * 100) / 100)

/** The zoom for an opened paragraph: as wide as the screen, but its text no larger than reading size
 * (a short heading would otherwise fill the screen at over 200 %). */
export function paragraphZoomFor(available: number, width: number, size: number): number | null {
  const wide = paragraphWidthZoom(available, width)
  return wide === null || size <= 0 ? wide : Math.min(wide, readingZoom(size))
}

/** The view's horizontal scroll while a paragraph is open: where it stood before, so leaving gives it back. */
export type SideScroll = { kind: 'free' } | { kind: 'held'; left: number }
export const SIDE_FREE: SideScroll = { kind: 'free' }
/** A paragraph opens with the view at `left`; moving on to the next one keeps the place from before the first. */
export const holdSide = (state: SideScroll, left: number): SideScroll => (state.kind === 'held' ? state : { kind: 'held', left })
/** The paragraph closed: the place to go back to (null when nothing was held). */
export const releaseSide = (state: SideScroll): { state: SideScroll; left: number | null } => ({ state: SIDE_FREE, left: state.kind === 'held' ? state.left : null })

/** The scrollLeft of a view `width` pixels wide that keeps a caret at `x` (content pixels) in sight with `room` around it. */
export function caretScroll(left: number, width: number, x: number, room: number): number {
  if (x < left + room) return Math.max(0, x - room)
  if (x > left + width - room) return x - width + room
  return left
}
