import { useCallback } from 'react'
import { changesOutsideContent, followAboveStart, followContent, leadFrames, scrollBefore, settleLead, steadyTail, UNMEASURED, type ContentOrigin, type LeadMotion } from '../core/steadyScroll'
import { cssTime } from '../core/paragraphZoom'
import { screenRectOf } from '../core/rects'

const originOf = (scroller: HTMLElement) => scroller.getBoundingClientRect().top + parseFloat(getComputedStyle(scroller).paddingTop)

/** Room below the content (the scroller's `::after`), so the page can stay where it is read (T26.9). */
const TAIL = '--steady-tail'
const tailOf = (scroller: HTMLElement) => parseFloat(scroller.style.getPropertyValue(TAIL)) || 0
export function setSteadyTail(scroller: HTMLElement, tail: number) {
  if (Math.abs(tail - tailOf(scroller)) < 0.5) return
  if (tail > 0) scroller.style.setProperty(TAIL, `${tail}px`)
  else scroller.style.removeProperty(TAIL)
}
/** Room above the content (the scroller's `::before`), where a page handed over stood lower than the content starts (T27.3). */
const LEAD = '--steady-lead'
export const leadOf = (scroller: HTMLElement) => parseFloat(scroller.style.getPropertyValue(LEAD)) || 0
export function setSteadyLead(scroller: HTMLElement, lead: number) {
  if (Math.abs(lead - leadOf(scroller)) < 0.5) return
  if (lead > 0) scroller.style.setProperty(LEAD, `${lead}px`)
  else scroller.style.removeProperty(LEAD)
}
/** Per steady scroller: where its content started when last followed, and the scroll it last had on purpose (by the reader,
 * by following, or set through `scrollSteadily`). */
const steady = new WeakMap<HTMLElement, { origin: ContentOrigin; known: number }>()
/**
 * Sets the scroll of a steady scroller to a place worked out from the layout as it is now (T26.9): a change of that layout
 * made in the same commit is counted already, and one that comes before the scroll event follows from here.
 */
export function scrollSteadily(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top
  steady.set(scroller, { origin: { kind: 'measured', top: originOf(scroller) }, known: scroller.scrollTop })
}
/** What ends the ride of a settling page early: the reader scrolls or types. A tap does not, it hits the page where it is drawn. */
const SETTLE_NOW = ['wheel', 'touchmove', 'keydown'] as const
/**
 * The page handed over stood where the document showed it; now the room above it goes and it rides up to its place under
 * the head (T28.2), after a beat (`--dur`) in `--dur` with `--ease`; with reduced motion it fades in there instead. The layout
 * is final at once and the page is only drawn where it stood (Web Animations on the scroller's children, `data-lead-motion`
 * while it runs), so the scroll is never set under a swipe: scrolling or a key ends the ride at its end. Returns how far the
 * page rose (0 without room above it), so „Beenden“ can give the document the place from before (`handBack`).
 */
export function settleSteadyLead(scroller: HTMLElement): number {
  const lead = leadOf(scroller)
  if (!lead) return 0
  const plan = settleLead(lead, scroller.scrollTop)
  setSteadyLead(scroller, 0)
  scrollSteadily(scroller, plan.top)
  rideContent(scroller, plan.by, 'after-a-beat')
  return plan.by
}
/**
 * The content of a scroller is laid out `by` pixels higher than it was seen (negative: lower) and rides there from where it
 * was seen, in `--dur` with `--ease` (`after-a-beat`: once `--dur` has passed); with reduced motion it fades out there and in
 * at its place, without a way. Only what is in view rides. Scrolling, a wheel or a key end the ride at once; a tap does not.
 */
export function rideContent(scroller: HTMLElement, by: number, start: 'now' | 'after-a-beat' = 'now') {
  const style = getComputedStyle(scroller), duration = cssTime(style.getPropertyValue('--dur'))
  const motion: LeadMotion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'fade' : 'ride'
  const seen = scroller.getBoundingClientRect(), reach = Math.abs(by)
  const children = Array.from(scroller.children).filter(child => {
    const box = child.getBoundingClientRect()
    return box.bottom >= seen.top - reach && box.top <= seen.bottom + reach
  })
  const frames = leadFrames(by, motion)
  if (!frames.length || !duration || !children.length || children.some(child => typeof child.animate !== 'function')) return
  const easing = style.getPropertyValue('--ease').trim() || 'ease-out'
  const rides = children.map(child => child.animate(frames, { duration, delay: start === 'now' ? 0 : duration, easing, fill: 'backwards' }))
  const now = () => rides.forEach(ride => ride.finish())
  const view = scroller.ownerDocument.defaultView ?? window
  SETTLE_NOW.forEach(type => view.addEventListener(type, now, { capture: true, passive: true }))
  scroller.dataset.leadMotion = motion
  let left = rides.length
  const done = () => {
    if (--left > 0) return
    SETTLE_NOW.forEach(type => view.removeEventListener(type, now, { capture: true }))
    delete scroller.dataset.leadMotion
  }
  rides.forEach(ride => { ride.onfinish = done; ride.oncancel = done })
}
/** Where a page is laid out, a ride that only draws it elsewhere for a moment left out (`rideContent`, T28.2). */
export function laidOut(page: HTMLElement) {
  // The ride moves the scroller's children: the page itself or what holds it.
  let rider: HTMLElement = page
  while (rider.parentElement && !rider.parentElement.dataset.leadMotion && rider.parentElement !== document.body) rider = rider.parentElement
  const riding = !!rider.parentElement?.dataset.leadMotion && rider.getAnimations().length > 0
  const box = screenRectOf(page.getBoundingClientRect()), shift = riding ? new DOMMatrixReadOnly(getComputedStyle(rider).transform).m42 : 0
  return shift ? { ...box, top: box.top - shift, bottom: box.bottom - shift } : box
}

/** How far the content alone, without the added room, lets the view scroll (negative when it ends before the view does). */
export function contentMax(scroller: HTMLElement) {
  const box = scroller.getBoundingClientRect()
  const end = Math.max(box.top, ...Array.from(scroller.children, child => child.getBoundingClientRect().bottom))
  return end - box.top + scroller.scrollTop + parseFloat(getComputedStyle(scroller).paddingBottom) - scroller.clientHeight
}

/**
 * Ref for the page scroller: when a bar above it appears (Schwärzen) or a strip docks over it (Zeichen-, Formleiste),
 * the scroll moves by the same amount, so the page does not jump under the reader (T25.2).
 * A bar is a DOM change, so the scroll follows in the microtask right after the commit (T26.14): waiting for the resize
 * observer would leave the page until the next frame where it is never drawn, and a tap in that gap would land beside
 * what the reader sees. The resize observer catches what is no DOM change (window size, fonts).
 * Also the head of „Text ändern“ (T26.9). Where the content is too short to scroll that far, it gets the room below it,
 * given back as the reader scrolls up; where the view grew and the browser cut the scroll back, it follows from before.
 */
export function useSteadyContent() {
  return useCallback((scroller: HTMLElement | null) => {
    if (!scroller) return
    const state = { origin: UNMEASURED, known: scroller.scrollTop }
    steady.set(scroller, state)
    const now = () => steady.get(scroller) ?? state
    const follow = () => {
      const was = now(), next = followContent(was.origin, originOf(scroller))
      let top = scroller.scrollTop
      if (next.scrollBy) {
        const above = followAboveStart(scrollBefore(top, was.known, scroller.scrollHeight - scroller.clientHeight) + next.scrollBy, leadOf(scroller))
        setSteadyLead(scroller, above.lead)
        top = above.top
        if (top > scroller.scrollHeight - scroller.clientHeight) setSteadyTail(scroller, steadyTail(top, contentMax(scroller)))
        scroller.scrollTop = top
      }
      steady.set(scroller, { origin: next.origin, known: scroller.scrollTop })
    }
    // Only scrolling up gives the room back: the scroll events of the app's own moves change nothing.
    const scrolled = () => {
      const was = now(), up = scroller.scrollTop < was.known
      steady.set(scroller, { ...was, known: scroller.scrollTop })
      if (up && tailOf(scroller)) setSteadyTail(scroller, Math.min(tailOf(scroller), steadyTail(scroller.scrollTop, contentMax(scroller))))
    }
    scroller.addEventListener('scroll', scrolled, { passive: true })
    follow()
    const resized = new ResizeObserver(follow)
    resized.observe(scroller)
    const insideContent = (node: Node) => node !== scroller && scroller.contains(node)
    const changed = new MutationObserver(records => {
      if (changesOutsideContent(records.map(record => record.target), insideContent)) follow()
    })
    changed.observe(scroller.ownerDocument.body, { subtree: true, childList: true, attributes: true, characterData: true })
    return () => { resized.disconnect(); changed.disconnect(); scroller.removeEventListener('scroll', scrolled) }
  }, [])
}
