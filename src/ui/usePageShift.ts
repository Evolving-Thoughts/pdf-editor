import { useLayoutEffect, useState } from 'react'
import { pageShift } from '../core/notePlace'

/** The panel collapsed to its tab: 56 px and its border (app.css `.editor-body > .foil-panel[data-collapsed]`). */
const PANEL_COLLAPSED = 57

/**
 * Keeps the pages where they stood while the panel opens or closes beside them (T26.7). The shift follows the panel's width frame by
 * frame and is written straight to the pages (`--page-shift`), so the page never lags a frame behind the panel; React gets
 * it too, for the room right of the page.
 */
export function usePageShift(element: HTMLElement | null, page: number, beside: boolean): number {
  const [shift, setShift] = useState(0)
  useLayoutEffect(() => {
    if (!element) return
    const panel = beside ? element.closest('.editor-body')?.querySelector<HTMLElement>(':scope > .foil-panel') ?? null : null
    const apply = () => {
      // What the open panel takes (app.css `--foil-panel-w` and its border): a sliding panel is judged as it stands open.
      const open = panel ? parseFloat(getComputedStyle(panel).getPropertyValue('--foil-panel-w')) + 1 - PANEL_COLLAPSED : NaN
      const next = panel ? pageShift(element.clientWidth, page, panel.offsetWidth - PANEL_COLLAPSED, Number.isNaN(open) ? undefined : open) : 0
      element.style.setProperty('--page-shift', `${next}px`)
      setShift(next)
    }
    apply()
    if (!panel) return
    const observer = new ResizeObserver(apply)
    observer.observe(element)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [element, page, beside])
  return shift
}
