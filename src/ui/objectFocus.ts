import { focusWhenShown } from './focusWhenShown'
import { focusTarget } from './focusPlace'

/** Puts the focus on the object once it is drawn (a grip appears with the selection), without scrolling. */
export function focusObject(id: string) {
  focusWhenShown(() => focusTarget(id), { preventScroll: true })
}

/** After the focused object lost its selection (and with it its grip), the focus stays on its page instead of falling to the body. */
export function keepFocusOnPage(page: Element | null) {
  requestAnimationFrame(() => {
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    const anchor = page?.matches('[tabindex]') ? page as HTMLElement : page?.querySelector<HTMLElement>('.textLayer[tabindex]')
    anchor?.focus({ preventScroll: true })
  })
}

/** The last line of a text selected in this page's text, in page points with the origin at the top left; null without one. */
export function selectedTextEnd(page: Element, rect: DOMRect, zoom: number): { left: number; top: number; right: number; bottom: number } | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(selection.rangeCount - 1)
  const layer = page.querySelector('.textLayer')
  if (!layer?.contains(range.startContainer) || !layer.contains(range.endContainer)) return null
  const last = [...range.getClientRects()].filter(box => box.width > 0 && box.height > 0).at(-1)
  if (!last) return null
  return { left: (last.left - rect.left) / zoom, top: (last.top - rect.top) / zoom, right: (last.right - rect.left) / zoom, bottom: (last.bottom - rect.top) / zoom }
}

/** A text selected in a page's text, kept when a tool takes the text layer away: the page and the end of the selection. */
export interface HeldSelection { pageIndex: number; end: { left: number; top: number; right: number; bottom: number } }

export function holdTextSelection(zoom: number): HeldSelection | null {
  const page = window.getSelection()?.anchorNode?.parentElement?.closest<HTMLElement>('.pages .page[data-page-index]')
  const end = page ? selectedTextEnd(page, page.getBoundingClientRect(), zoom) : null
  return page && end ? { pageIndex: Number(page.dataset.pageIndex), end } : null
}
