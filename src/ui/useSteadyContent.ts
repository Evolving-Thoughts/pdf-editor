import { useCallback } from 'react'
import { changesOutsideContent, followAboveStart, followContent, scrollBefore, steadyTail, UNMEASURED, type ContentOrigin } from '../core/steadyScroll'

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
