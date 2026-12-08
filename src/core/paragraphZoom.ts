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
/** A paragraph zoom of less than a quarter more does not help reading, it only makes the page jump (T28.2: 62 → 72 %). */
const MIN_STEP = 1.25
const worthZooming = (target: number | null, base: number): target is number => target !== null && target >= base * MIN_STEP - .005

/** The zoom at which a paragraph `width` points wide fills `available` pixels; null without room. */
export function paragraphWidthZoom(available: number, width: number): number | null {
  if (available <= 0 || width <= 0) return null
  return clampZoom(Math.floor((available / (width + 2 * MARGIN)) * 100) / 100)
}

/** A paragraph opens at `current` zoom: zoom in to `target`, never below the zoom from before the first paragraph, and not by a small step. */
export function openParagraph(state: ParagraphZoom, current: number, target: number | null): { state: ParagraphZoom; zoom: number } {
  // Changed by hand while a paragraph was open: that zoom is the user's.
  if (state.kind === 'zoomed' && !same(current, state.zoom)) return { state: NOT_ZOOMED, zoom: current }
  const base = state.kind === 'zoomed' ? state.before : current
  if (!worthZooming(target, base)) return { state: NOT_ZOOMED, zoom: base }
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

/** The scrollLeft of a view `width` pixels wide that keeps a caret at `x` (content pixels) in sight with `room` around it.
 * `paragraph` (content pixels): a paragraph that fits the view stays whole in it, a wider one is not scrolled past its edges (T27.3). */
export function caretScroll(left: number, width: number, x: number, room: number, paragraph?: { left: number; right: number }): number {
  const next = x < left + room ? Math.max(0, x - room) : x > left + width - room ? x - width + room : left
  if (!paragraph) return next
  const low = Math.min(paragraph.left, paragraph.right - width), high = Math.max(paragraph.left, paragraph.right - width)
  return Math.max(0, Math.min(high, Math.max(low, next)))
}

/**
 * The room changed while a paragraph is zoomed (the phone turned, T26.14): `before` is the zoom the page gets in the new room,
 * `target` the paragraph's zoom there. The paragraph stays zoomed, and closing gives back the new fit. Null when the zoom
 * is not the paragraph's (none held, or changed by hand): then the page follows the room as usual.
 */
export function refitParagraph(state: ParagraphZoom, current: number, before: number, target: number | null): { state: ParagraphZoom; zoom: number } | null {
  if (state.kind !== 'zoomed' || !same(current, state.zoom)) return null
  if (!worthZooming(target, before)) return { state: NOT_ZOOMED, zoom: before }
  return { state: { kind: 'zoomed', before, zoom: target }, zoom: target }
}

/** A box's left, top and width on screen or on the stage, in pixels. */
export interface Spot { left: number; top: number; width: number }

/** How the zoom moves (T26.14): the page rides from the old zoom to the new one, or with reduced motion only fades in. */
export type ZoomMotion = 'ride' | 'fade'

/**
 * The start of the zoom ride: a transform (origin at the stage's top left) that draws the stage, already laid out at the new
 * zoom, so that the paragraph stands where it stood before (`before`, in the view). `stage`: the stage's corner in the view
 * now; `inStage`: the paragraph on the stage now. Animated to no transform, the paragraph grows into its new place.
 */
export function zoomFlight(before: Spot, stage: { left: number; top: number }, inStage: Spot): { x: number; y: number; scale: number } {
  const scale = before.width / inStage.width
  return { scale, x: before.left - stage.left - scale * inStage.left, y: before.top - stage.top - scale * inStage.top }
}

/** A CSS time („.22s“, „160ms“) in milliseconds; 0 for anything else. */
export function cssTime(value: string): number {
  const match = /^\s*(\d*\.?\d+)(ms|s)\s*$/.exec(value)
  return match ? Number(match[1]) * (match[2] === 's' ? 1000 : 1) : 0
}
