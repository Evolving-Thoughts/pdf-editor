import { useCallback } from 'react'
import { changesOutsideContent, followContent, UNMEASURED, type ContentOrigin } from '../core/steadyScroll'

const originOf = (scroller: HTMLElement) => scroller.getBoundingClientRect().top + parseFloat(getComputedStyle(scroller).paddingTop)

/**
 * Ref for the page scroller: when a bar above it appears (Schwärzen) or a strip docks over it (Zeichen-, Formleiste),
 * the scroll moves by the same amount, so the page does not jump under the reader (T25.2).
 * A bar is a DOM change, so the scroll follows in the microtask right after the commit (T26.14): waiting for the resize
 * observer would leave the page until the next frame where it is never drawn, and a tap in that gap would land beside
 * what the reader sees. The resize observer catches what is no DOM change (window size, fonts).
 */
export function useSteadyContent() {
  return useCallback((scroller: HTMLElement | null) => {
    if (!scroller) return
    let origin: ContentOrigin = UNMEASURED
    const follow = () => {
      const next = followContent(origin, originOf(scroller))
      origin = next.origin
      if (next.scrollBy) scroller.scrollTop += next.scrollBy
    }
    follow()
    const resized = new ResizeObserver(follow)
    resized.observe(scroller)
    const insideContent = (node: Node) => node !== scroller && scroller.contains(node)
    const changed = new MutationObserver(records => {
      if (changesOutsideContent(records.map(record => record.target), insideContent)) follow()
    })
    changed.observe(scroller.ownerDocument.body, { subtree: true, childList: true, attributes: true, characterData: true })
    return () => { resized.disconnect(); changed.disconnect() }
  }, [])
}
