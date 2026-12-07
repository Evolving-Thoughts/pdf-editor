import { useLayoutEffect, useState, type RefObject } from 'react'
import { pageShift, sourceShift } from '../core/notePlace'

/** The panel collapsed to its tab: 56 px and its border (app.css `.editor-body > .foil-panel[data-collapsed]`). */
const PANEL_COLLAPSED = 57

/**
 * Keeps the pages where they stood while the panel opens or closes beside them (T26.7). The shift follows the panel's width frame by
 * frame and is written straight to the workspace (`--page-shift`), so the page never lags a frame behind the panel; React gets
 * it too, for the room right of the page. „Text ändern“ takes the same shift (`sourceShift`), so its page opens where the document's
 * stood, unless the centred page has the column for its states (T26.13).
 * `scroller`: the element that scrolls the pages now (`.pages` or `.source-scroller`), null while neither shows.
 */
export function usePageShift(workspace: RefObject<HTMLElement | null>, scroller: HTMLElement | null, page: number, beside: boolean): number {
  const [shift, setShift] = useState(0)
  useLayoutEffect(() => {
    const host = workspace.current
    if (!host || !scroller) return
    const panel = beside ? host.closest('.editor-body')?.querySelector<HTMLElement>(':scope > .foil-panel') ?? null : null
    const apply = () => {
      // What the open panel takes (app.css `--foil-panel-w` and its border): a sliding panel is judged as it stands open.
      const open = panel ? parseFloat(getComputedStyle(panel).getPropertyValue('--foil-panel-w')) + 1 - PANEL_COLLAPSED : NaN
      const source = scroller.classList.contains('source-scroller')
      const next = panel ? (source ? sourceShift : pageShift)(scroller.clientWidth, page, panel.offsetWidth - PANEL_COLLAPSED, Number.isNaN(open) ? undefined : open) : 0
      // Each view has its own variable: „Text ändern“ lays out its page unshifted first and measures its column there.
      host.style.setProperty(source ? '--source-shift' : '--page-shift', `${next}px`)
      host.style.setProperty(source ? '--page-shift' : '--source-shift', '0px')
      setShift(next)
    }
    apply()
    if (!panel) return
    const observer = new ResizeObserver(apply)
    observer.observe(scroller)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [workspace, scroller, page, beside])
  return shift
}
