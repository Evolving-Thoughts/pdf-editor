// Whether the page zoom follows the room it gets. Pure, no React.
import { MAX_ZOOM } from './viewerState'

/** Fitted: as wide as the room, at most `max`. Free: set by hand, kept as it is. */
export type ZoomFit = { kind: 'fitted'; max: number } | { kind: 'free' }

/** A newly opened document: as wide as fits, never above 100 %. */
export const OPENED: ZoomFit = { kind: 'fitted', max: 1 }
/** „An Breite anpassen“. */
export const WIDTH: ZoomFit = { kind: 'fitted', max: MAX_ZOOM }
export const FREE: ZoomFit = { kind: 'free' }

/** The zoom after the room changed (window, panel); `widthZoom` is the zoom that fills the new room. */
export function zoomAfterResize(fit: ZoomFit, zoom: number, widthZoom: number | null): number {
  if (fit.kind === 'free' || widthZoom === null) return zoom
  return Math.min(fit.max, widthZoom)
}

/** Opening a document: fitted when it is wider than the room, else the zoom stays (fitted only at 100 %). */
export function openedZoom(zoom: number, widthZoom: number): { zoom: number; fit: ZoomFit } {
  if (widthZoom < 1) return { zoom: widthZoom, fit: OPENED }
  return { zoom, fit: zoom === 1 ? OPENED : FREE }
}

/** Whether a loaded PDF is a document just opened, or the open one again after a change (text taken over, pages edited). */
export type LoadedPdf = 'new' | 'same'

/** A document loaded again keeps its fit and only follows the room; a new one starts as opened. */
export function zoomForLoadedPdf(loaded: LoadedPdf, fit: ZoomFit, zoom: number, widthZoom: number): { zoom: number; fit: ZoomFit } {
  return loaded === 'same' ? { zoom: zoomAfterResize(fit, zoom, widthZoom), fit } : openedZoom(zoom, widthZoom)
}
