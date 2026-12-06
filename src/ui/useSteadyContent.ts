import { useCallback } from 'react'
import { followContent, UNMEASURED, type ContentOrigin } from '../core/steadyScroll'

const originOf = (scroller: HTMLElement) => scroller.getBoundingClientRect().top + parseFloat(getComputedStyle(scroller).paddingTop)

/**
 * Ref for the page scroller: when a bar above it appears (Schwärzen) or a strip docks over it (Zeichen-, Formleiste),
 * the scroll moves by the same amount, so the page does not jump under the reader (T25.2). Resize observations arrive
 * after layout and before paint, so the jump is never drawn.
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
    const observer = new ResizeObserver(follow)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [])
}
