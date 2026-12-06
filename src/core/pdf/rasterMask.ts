/** Pixel rectangle (row 0 at the top) an area covers on a page image, rounded outward so partly covered pixels are masked too. */
export function maskPixels(mark: { x: number; y: number; width: number; height: number }, view: { width: number; height: number }, size: { width: number; height: number }) {
  const left = Math.max(0, Math.floor(mark.x / view.width * size.width)), top = Math.max(0, Math.floor((view.height - mark.y - mark.height) / view.height * size.height))
  const right = Math.min(size.width, Math.ceil((mark.x + mark.width) / view.width * size.width)), bottom = Math.min(size.height, Math.ceil((view.height - mark.y) / view.height * size.height))
  return { left, top, width: right - left, height: bottom - top }
}
