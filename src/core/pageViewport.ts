// Where the pages sit in the scrolling view. Measuring stays in the UI; this is the
// arithmetic on those measurements, in screen pixels.
export interface Box { left: number; right: number; top: number; bottom: number }

export function visibleArea(page: Box, view: Box) {
  return Math.max(0, Math.min(page.bottom, view.bottom) - Math.max(page.top, view.top)) *
    Math.max(0, Math.min(page.right, view.right) - Math.max(page.left, view.left))
}

/** The page with the largest visible area. The fallback stands when none is visible. */
export function largestVisiblePage(pages: readonly { index: number; box: Box }[], view: Box, fallback: number) {
  let best = fallback, area = 0
  for (const { index, box } of pages) {
    const visible = visibleArea(box, view)
    if (visible > area) { area = visible; best = index }
  }
  return best
}

/** The page another view takes over (T27.3): the one the reader sees most of, and where its top edge stands on screen;
 * without a visible page the fallback, shown from its start. */
export function handedPage(pages: readonly { index: number; box: Box }[], view: Box, fallback: number): { index: number; top: number | undefined } {
  const index = largestVisiblePage(pages, view, -1)
  return index < 0 ? { index: fallback, top: undefined } : { index, top: pages.find(page => page.index === index)!.box.top }
}

/** The middle of what is visible of a page, in page points with y upwards. */
export function visibleCenter(page: Box, view: Box, zoom: number, pageHeight: number) {
  return {
    x: ((Math.max(page.left, view.left) + Math.min(page.right, view.right)) / 2 - page.left) / zoom,
    y: pageHeight - ((Math.max(page.top, view.top) + Math.min(page.bottom, view.bottom)) / 2 - page.top) / zoom,
  }
}

/** The visible part of a page in page points with the origin at its top left corner. */
export function pageView(page: Box, view: Box, zoom: number): Box {
  return {
    left: (Math.max(page.left, view.left) - page.left) / zoom, top: (Math.max(page.top, view.top) - page.top) / zoom,
    right: (Math.min(page.right, view.right) - page.left) / zoom, bottom: (Math.min(page.bottom, view.bottom) - page.top) / zoom,
  }
}

export interface HitPoint { x: number; y: number }
export const polygonCenter = (polygon: readonly HitPoint[]): HitPoint => ({
  x: polygon.reduce((sum, p) => sum + p.x, 0) / polygon.length,
  y: polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length,
})

/** How far to scroll so a point on a page lands in the part of the view no panel covers. */
export function scrollToPoint(
  point: HitPoint, page: Box, view: Box, zoom: number,
  client: { width: number; height: number }, panel?: Box,
) {
  const centeredX = view.left + client.width / 2
  const covers = !!panel && centeredX >= panel.left && centeredX <= panel.right
  // A panel in the lower half is a sheet at the bottom (phones); otherwise it hangs from the top.
  const atBottom = covers && (panel.top + panel.bottom) / 2 > view.top + client.height / 2
  const clamp = (value: number) => Math.max(0, Math.min(client.height, value))
  const coveredTop = covers && !atBottom ? clamp(panel.bottom - view.top + 8) : 0
  const coveredBottom = atBottom ? clamp(view.top + client.height - panel.top + 8) : 0
  return {
    left: page.left - view.left + point.x * zoom - client.width / 2,
    top: page.top - view.top + point.y * zoom - (coveredTop + (client.height - coveredTop - coveredBottom) / 2),
  }
}
