// Pure viewer zoom logic — no React, no PDF libraries.
/** A quarter shows several pages at once for an overview (T25.6). */
export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 3
export const ZOOM_STEP = 0.25

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

export function zoomIn(zoom: number): number {
  return clampZoom(zoom + ZOOM_STEP)
}

export function zoomOut(zoom: number): number {
  return clampZoom(zoom - ZOOM_STEP)
}

/** Zoom at which the widest page fills the available width; null without pages or room. */
export function fitWidthZoom(availableWidth: number, pageWidths: readonly number[]): number | null {
  const widest = Math.max(0, ...pageWidths)
  if (widest <= 0 || availableWidth <= 0) return null
  return clampZoom(Math.floor((availableWidth / widest) * 100) / 100)
}
