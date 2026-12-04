// Where a movable toolbar may sit inside the workspace. Screen pixels, y downwards.
export interface BarPosition { x: number; y: number }
interface Size { width: number; height: number }

export const BAR_HOME: BarPosition = { x: 16, y: 16 }
const MARGIN = 8

/** Keeps the bar reachable, also in a space too small for it. */
export function boundBar(next: BarPosition, space: Size, bar: Size): BarPosition {
  return {
    x: Math.max(MARGIN, Math.min(next.x, Math.max(MARGIN, space.width - bar.width - MARGIN))),
    y: Math.max(MARGIN, Math.min(next.y, Math.max(MARGIN, space.height - bar.height - MARGIN))),
  }
}

const GUTTER = 16
/** Up to this workspace width the bar docks at an edge of the workspace (phones). */
export const NARROW_WORKSPACE = 640

/**
 * Where a bar starts before anyone moves it: in the free strip beside the page when it fits there,
 * docked at the bottom (or `top`) on narrow screens, otherwise the top corner. `page` is relative to the space.
 */
export type NarrowDock = 'top' | 'bottom'
export function homeBar(space: Size, bar: Size, page: { left: number; right: number } | null, dock: NarrowDock = 'bottom'): BarPosition {
  const need = bar.width + GUTTER + MARGIN
  let next = BAR_HOME
  if (page && page.left >= need) next = { x: page.left - GUTTER - bar.width, y: GUTTER }
  else if (page && space.width - page.right >= need) next = { x: page.right + GUTTER, y: GUTTER }
  else if (space.width <= NARROW_WORKSPACE) next = { x: MARGIN, y: dock === 'top' ? MARGIN : space.height - bar.height - MARGIN }
  return boundBar(next, space, bar)
}

/**
 * Like `homeBar`, for a bar that also has a narrow column form: when the wide bar does not fit beside
 * the page but the column does, the column sits there instead of covering the page.
 */
export function homeLayout(space: Size, wide: Size, compactWidth: number | null, page: { left: number; right: number } | null, dock: NarrowDock = 'bottom'): { position: BarPosition; compact: boolean } {
  const fits = (width: number) => !!page && Math.max(page.left, space.width - page.right) >= width + GUTTER + MARGIN
  if (compactWidth !== null && space.width > NARROW_WORKSPACE && !fits(wide.width) && fits(compactWidth))
    return { position: homeBar(space, { ...wide, width: compactWidth }, page, dock), compact: true }
  return { position: homeBar(space, wide, page, dock), compact: false }
}

/** The grip's keys. Null for any other key. */
export function barKeyTarget({ key, shiftKey }: { key: string; shiftKey: boolean }, from: BarPosition): BarPosition | null {
  const step = shiftKey ? 40 : 10
  if (key === 'Home') return BAR_HOME
  if (key === 'ArrowLeft') return { ...from, x: from.x - step }
  if (key === 'ArrowRight') return { ...from, x: from.x + step }
  if (key === 'ArrowUp') return { ...from, y: from.y - step }
  if (key === 'ArrowDown') return { ...from, y: from.y + step }
  return null
}

export interface Rect { left: number; top: number; right: number; bottom: number }
const GAP = 6
/** Never flush with the edge: on phones the page reaches the screen edge. */
const EDGE_INSET = 8

/**
 * Where an element's own toolbar goes: above the element, below when there is
 * no room above, always inside the visible area. Hidden once the element has
 * left that area, so the bar never floats over unrelated content.
 */
export function floatingBarPosition(element: Rect, bar: Size, area: Rect): { left: number; top: number; hidden: boolean } {
  const hidden = element.bottom < area.top || element.top > area.bottom || element.right < area.left || element.left > area.right
  let top = element.top - bar.height - GAP
  if (top < area.top) top = element.bottom + GAP
  if (top + bar.height > area.bottom) top = area.bottom - bar.height
  top = Math.max(area.top, top)
  const left = Math.max(area.left + EDGE_INSET, Math.min(element.left, area.right - bar.width - EDGE_INSET))
  return { left, top, hidden }
}
