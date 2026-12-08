import { focusWhenShown } from './focusWhenShown'

/** The elements that stand for an object on the page, with the attribute carrying its id. */
const OWNERS: readonly [selector: string, key: string][] = [
  ['.textbox[data-textbox-id]', 'textboxId'],
  ['.image-overlay[data-image-id]', 'imageId'],
  ['.shape-overlay[data-shape-id]', 'shapeId'],
  ['.comment-pin[data-comment-id]', 'commentId'],
  ['.redaction-overlay[data-redaction-id]', 'redactionId'],
]
const ANY_OWNER = OWNERS.map(([selector]) => selector).join(',')

/** The id of the object on the page the element belongs to, if any. */
function ownerId(element: Element): string | null {
  const owner = element.closest<HTMLElement>(ANY_OWNER)
  if (!owner?.closest('.pages')) return null
  for (const [, key] of OWNERS) if (owner.dataset[key]) return owner.dataset[key]!
  return null
}

/** The arrow keys move (T28.1) and Entf/Backspace delete (T28.8) what is chosen only while it, or the frame of its group, has the focus: never unseen, never from a panel, menu or field. */
export function holdsChosen(target: Element | null, ids: readonly string[]): boolean {
  if (!target || !ids.length) return false
  if (target.closest('.pages .group-frame')) return true
  const id = ownerId(target)
  return !!id && ids.includes(id)
}

/** The element that takes the focus for an object on the page: a textbox's move grip, the image, shape, pin or area itself. */
export function focusTarget(id: string): HTMLElement | null {
  const key = CSS.escape(id)
  return document.querySelector<HTMLElement>(
    `.pages .textbox[data-textbox-id="${key}"] .textbox-grip, .pages .image-overlay[data-image-id="${key}"], ` +
    `.pages .shape-overlay[data-shape-id="${key}"], .pages .comment-pin[data-comment-id="${key}"], .pages .redaction-overlay[data-redaction-id="${key}"]`)
}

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
