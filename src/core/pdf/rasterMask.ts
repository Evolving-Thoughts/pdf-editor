import type { PixelMargin } from '../redactions'

interface Mask { x: number; y: number; width: number; height: number; fill: 'black' | 'white'; margin?: PixelMargin }
type Extent = { width: number; height: number }

/** What to paint over a page image, in order: first the margins of areas that were cut short of a neighbouring line, then the areas. */
export function maskRects(marks: readonly Mask[], view: Extent, size: Extent) {
  const wide = marks.flatMap(mark => mark.margin ? [{ ...mark, y: mark.y - mark.margin.below, height: mark.height + mark.margin.above + mark.margin.below }] : [])
  return [...wide, ...marks].map(mark => ({ ...maskPixels(mark, view, size), fill: mark.fill }))
}

/** Pixel rectangle (row 0 at the top) an area covers on a page image, rounded outward so partly covered pixels are masked too. */
export function maskPixels(mark: { x: number; y: number; width: number; height: number }, view: { width: number; height: number }, size: { width: number; height: number }) {
  const left = Math.max(0, Math.floor(mark.x / view.width * size.width)), top = Math.max(0, Math.floor((view.height - mark.y - mark.height) / view.height * size.height))
  const right = Math.min(size.width, Math.ceil((mark.x + mark.width) / view.width * size.width)), bottom = Math.min(size.height, Math.ceil((view.height - mark.y) / view.height * size.height))
  return { left, top, width: right - left, height: bottom - top }
}
