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
