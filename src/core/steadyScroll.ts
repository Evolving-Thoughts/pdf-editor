/**
 * Where the scrolled content starts on screen, scrolling left out (scroller top + its top padding). Bars that appear
 * above the page or dock over it move this origin; the scroll follows, so the text being read stays where it was.
 */
export type ContentOrigin =
  | { kind: 'unmeasured' }
  | { kind: 'measured'; top: number }

export const UNMEASURED: ContentOrigin = { kind: 'unmeasured' }

/** How far to scroll so the content keeps its place on screen after the origin moved to `top`. */
export function followContent(origin: ContentOrigin, top: number): { origin: ContentOrigin; scrollBy: number } {
  if (origin.kind === 'unmeasured') return { origin: { kind: 'measured', top }, scrollBy: 0 }
  const scrollBy = top - origin.top
  if (Math.abs(scrollBy) < 0.5) return { origin, scrollBy: 0 }
  return { origin: { kind: 'measured', top }, scrollBy }
}

/** Whether a batch of DOM changes can move the content's origin: changes inside the scrolled content (pages, drawings) cannot. */
export function changesOutsideContent<T>(targets: Iterable<T>, insideContent: (target: T) => boolean): boolean {
  for (const target of targets) if (!insideContent(target)) return true
  return false
}

/**
 * A view that takes over from another puts the page where the other showed it (T26.9): the scroll that moves the page's
 * top edge from `now` to `wanted` on screen, and the room `tail` the content needs below it so the scroller can go that far
 * (`max`: how far it can scroll now, negative when the content ends before the end of the view).
 * Above the start of the content the page cannot go: there it stays at the start.
 */
export function placePageTop(wanted: number, now: number, scroll: { top: number; max: number }): { top: number; tail: number } {
  const top = Math.max(0, scroll.top + now - wanted)
  return { top, tail: steadyTail(top, scroll.max) }
}

/**
 * Room below the content, so the view can scroll to `top` although the content alone lets it go only to `max` (T26.9).
 * Taken again as the reader scrolls up, the room shrinks with the scroll and is gone once the content reaches on its own.
 */
export function steadyTail(top: number, max: number): number {
  return Math.max(0, top - max)
}

/**
 * Where the scroll stood before a change: when the view grows past the end of the content (a bar or a row of the head above
 * it goes away), the browser cuts the scroll back to the new end before the change can be followed; then the reader's place
 * is the one `known` from before (T26.9). `max`: how far the view can scroll now.
 */
export function scrollBefore(now: number, known: number, max: number): number {
  return now < known && now >= max - 0.5 ? known : now
}
