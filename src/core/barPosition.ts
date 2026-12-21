// Where a movable toolbar may sit inside the workspace. Screen pixels, y downwards.
import type { ScreenRect } from './rects'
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
/** Up to this workspace width the bar docks at the top of the workspace (phones, or beside an open panel). */
const NARROW_WORKSPACE = 640

/** Where a bar sits until someone moves it. */
export type BarHome =
  /** In the free strip beside the page, as the narrow column when only that fits. */
  | { kind: 'beside'; position: BarPosition; compact: boolean }
  /** A strip across the top of the workspace; the page starts below it instead of under the bar. */
  | { kind: 'docked' }
  | { kind: 'corner'; position: BarPosition }

/** A bar's widths and whether it must keep off the page start when nothing fits beside the page. `prefer: 'compact'`: the
 * column beside the page wherever it fits, so the bar keeps one form with and without the panel (T26.13). */
export interface BarForms { wide: number; compact: number | null; dockWhenCrowded: boolean; prefer?: 'compact' }

/** `page` is relative to the space. */
export function homeLayout(space: Size, forms: BarForms, page: { left: number; right: number } | null): BarHome {
  const beside = (width: number): BarPosition | null => {
    if (!page) return null
    const need = width + GUTTER + MARGIN
    if (page.left >= need) return { x: page.left - GUTTER - width, y: GUTTER }
    if (space.width - page.right >= need) return { x: page.right + GUTTER, y: GUTTER }
    return null
  }
  const first = forms.prefer === 'compact' && forms.compact !== null ? beside(forms.compact) : null
  if (first) return { kind: 'beside', position: first, compact: true }
  const wide = beside(forms.wide)
  if (wide) return { kind: 'beside', position: wide, compact: false }
  if (space.width <= NARROW_WORKSPACE) return { kind: 'docked' }
  const column = forms.compact === null ? null : beside(forms.compact)
  if (column) return { kind: 'beside', position: column, compact: true }
  if (forms.dockWhenCrowded && page) return { kind: 'docked' }
  return { kind: 'corner', position: BAR_HOME }
}

export function homePosition(home: BarHome): BarPosition {
  return home.kind === 'docked' ? { x: MARGIN, y: MARGIN } : home.position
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

const GAP = 6
/** Never flush with the edge: on phones the page reaches the screen edge. */
const EDGE_INSET = 8

/**
 * Where an element's own toolbar goes: above the element, below when there is
 * no room above, always inside the visible area. Hidden once the element has
 * left that area, so the bar never floats over unrelated content.
 */
export function floatingBarPosition(element: ScreenRect, bar: Size, area: ScreenRect): { left: number; top: number; hidden: boolean } {
  const hidden = element.bottom < area.top || element.top > area.bottom || element.right < area.left || element.left > area.right
  let top = element.top - bar.height - GAP
  if (top < area.top) top = element.bottom + GAP
  if (top + bar.height > area.bottom) top = area.bottom - bar.height
  top = Math.max(area.top, top)
  const left = Math.max(area.left + EDGE_INSET, Math.min(element.left, area.right - bar.width - EDGE_INSET))
  return { left, top, hidden }
}

interface Span { top: number; bottom: number }
/**
 * Phones (T28.6): how far the page scrolls so that the chosen ones stand in the free room above a list opened over their bar –
 * their bottom just above it, or, taller than the room, their top under the head. Never further than the page can scroll.
 */
export function clearOfList(chosen: Span, room: Span, scroll: { top: number; max: number }): number {
  const want = chosen.bottom - chosen.top > room.bottom - room.top ? chosen.top - room.top
    : chosen.bottom > room.bottom ? chosen.bottom - room.bottom
    : chosen.top < room.top ? chosen.top - room.top
    : 0
  return Math.max(-scroll.top, Math.min(scroll.max - scroll.top, want))
}

/** Where a short list opens at its bar: above or below it, and – only to keep clear of the group – moved sideways by `shift`
 *  pixels from its place under the trigger (right edges aligned); null keeps that place. */
export interface ListPlace { side: 'top' | 'bottom'; shift: number | null }

/**
 * Desktop: where a short list opens at the bar of a group. The bar floats above or below the group, so the list goes the other
 * way, never over the chosen ones. Where it does not fit there it opens towards the group, but moved sideways next to it if
 * the area has room. With room on neither side vertically it takes the larger one.
 */
export function listPlace(bar: Span, trigger: { left: number; right: number }, group: ScreenRect, list: Size, area: ScreenRect): ListPlace {
  const above = bar.top - GAP - area.top, below = area.bottom - bar.bottom - GAP
  const away = bar.bottom <= group.top + 1 ? 'top' : 'bottom'
  const fits = (side: 'top' | 'bottom') => (side === 'top' ? above : below) >= list.height
  const other = away === 'top' ? 'bottom' : 'top'
  const side = fits(away) ? away : fits(other) ? other : above > below ? 'top' : 'bottom'
  const home = trigger.right - list.width
  const inside = (left: number) => left >= area.left + EDGE_INSET && left + list.width <= area.right - EDGE_INSET
  const clear = (left: number) => left >= group.right || left + list.width <= group.left
  if (side === away || (inside(home) && clear(home))) return { side, shift: null }
  const beside = [group.right + GAP, group.left - GAP - list.width].filter(left => inside(left))
    .sort((a, b) => Math.abs(a - home) - Math.abs(b - home))[0]
  return { side, shift: beside === undefined ? null : beside - home }
}
