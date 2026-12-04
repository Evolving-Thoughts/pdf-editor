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
