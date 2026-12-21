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
 * top edge from `now` to `wanted` on screen, and the room the content needs so the page can stand there: `tail` below it
 * so the scroller can go that far (`max`: how far it can scroll now, negative when the content ends before the end of the
 * view), `lead` above it where the page stood lower than the content starts (T27.3: in the document a page further up
 * filled that place). `scroll.lead`: the room above the page now, part of `now` and `max`.
 */
export function placePageTop(wanted: number, now: number, scroll: { top: number; max: number; lead?: number }): { top: number; lead: number; tail: number } {
  const had = scroll.lead ?? 0, start = now + scroll.top - had, lead = Math.max(0, wanted - start)
  const top = Math.max(0, start - wanted)
  return { top, lead, tail: steadyTail(top, scroll.max - had + lead) }
}

/**
 * Following asks for a scroll above the start of the content (`top` < 0: the head above the view shrank). Where the page
 * stands lower than the content starts (room above it, `lead`), the room grows instead, so the page stays (T27.3);
 * without that room the page stands at the start and moves with it.
 */
export function followAboveStart(top: number, lead: number): { top: number; lead: number } {
  return top < 0 && lead > 0 ? { top: 0, lead: lead - top } : { top: Math.max(0, top), lead }
}

/**
 * The room above a handed page goes once the page stood there (T28.2): the scroll that puts the page at the start of the
 * content without the room (`top`), and how far the page rises on screen with it (`by`). Scrolled past the room, the scroll
 * takes it along and the page stays.
 */
export function settleLead(lead: number, top: number): { top: number; by: number } {
  const next = Math.max(0, top - lead)
  return { top: next, by: lead - (top - next) }
}

/** How the page reaches its place under the head (T28.2): it rides up, or with reduced motion it fades from where it stood to there. */
export type LeadMotion = 'ride' | 'fade'
type LeadFrame = { transform: string; opacity?: number; offset?: number }
/** Keyframes for a page laid out `by` pixels higher than it stood (negative: lower): drawn where it stood first, then at its
 *  place; none under a pixel. */
export function leadFrames(by: number, motion: LeadMotion): LeadFrame[] {
  if (Math.abs(by) < 0.5) return []
  const stood = `translateY(${by}px)`
  if (motion === 'ride') return [{ transform: stood }, { transform: 'none' }]
  return [
    { transform: stood, opacity: 1 }, { transform: stood, opacity: FADED, offset: 0.5 },
    { transform: 'none', opacity: FADED, offset: 0.5 }, { transform: 'none', opacity: 1 },
  ]
}
/** How far the page fades out where it stood before it fades in at its place: never quite gone. */
const FADED = 0.2

/**
 * Where „Beenden“ hands the page back to the document (T28.2): where it stood before the page rode up under the head, so the
 * document is where it was before „Text ändern“ opened. `shown`: the page's top edge as laid out now; `ridden`: how far it rode
 * up after opening (0 when it did not, or when another page was shown since). `seen`: where it is drawn now, still on its way
 * while the ride runs (a press on „Beenden“ does not end it). `from`: where it is seen now, so the document
 * can let it ride back down from there.
 */
export function handBack(shown: number, ridden: number, seen = shown): { top: number; from?: number } {
  return Math.abs(ridden) < 0.5 ? { top: shown } : { top: shown + ridden, from: seen }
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
