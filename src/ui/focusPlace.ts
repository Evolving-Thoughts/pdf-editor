// The DOM side of T29.3: reads the facts about a focused element for the key decision in core/keyOwner.ts and finds
// the elements of page objects from the one list PAGE_OBJECTS.
import { PAGE_OBJECTS, type FocusFacts, type PageObjectKind } from '../core/keyOwner'

/** Where typing goes: the one definition for every key handler. */
export const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const DIALOG = 'dialog, [role="menu"]'
const BAR = '.toolbar, [role="toolbar"], .floating-bar'

const ownerSelector = (kind: PageObjectKind) => `${kind.element}[${kind.attribute}]`
/** Every element that stands for a page object. */
export const PAGE_OBJECT = PAGE_OBJECTS.map(ownerSelector).join(', ')
export const OBJECT_ATTRIBUTES = PAGE_OBJECTS.map(kind => kind.attribute)

/** The kind and id of the page object the element belongs to, if it lies on a page of the document. */
export function pageObjectOf(element: Element | null): { kind: PageObjectKind; id: string; element: HTMLElement } | null {
  const owner = element?.closest<HTMLElement>(PAGE_OBJECT)
  if (!owner?.closest('.pages')) return null
  for (const kind of PAGE_OBJECTS) {
    const id = owner.getAttribute(kind.attribute)
    if (id && owner.matches(ownerSelector(kind))) return { kind, id, element: owner }
  }
  return null
}

/** The element on the page that stands for an object. */
export function objectElement(id: string): HTMLElement | null {
  const key = CSS.escape(id)
  return document.querySelector<HTMLElement>(PAGE_OBJECTS.map(kind => `.pages ${kind.element}[${kind.attribute}="${key}"]`).join(', '))
}

/** The element that takes the focus for an object: a textbox's move grip, the picture, shape, pin or area itself. */
export function focusTarget(id: string): HTMLElement | null {
  const key = CSS.escape(id)
  return document.querySelector<HTMLElement>(PAGE_OBJECTS.map(kind =>
    `.pages ${kind.element}[${kind.attribute}="${key}"]${kind.focus ? ` ${kind.focus}` : ''}`).join(', '))
}

/** The facts about the element a key press comes from. */
export function focusFacts(target: Element | null): FocusFacts {
  const page = target?.closest<HTMLElement>('.pages .page[data-page-index]')
  return {
    editable: !!target?.closest(EDITABLE),
    inDialog: !!target?.closest(DIALOG),
    dialogOpen: !!document.querySelector('dialog[open]'),
    inSourceText: !!target?.closest('.source-text'),
    objectId: pageObjectOf(target)?.id ?? null,
    groupFrame: !!target?.closest('.pages .group-frame'),
    inBar: !!target?.closest(BAR),
    pageIndex: page ? Number(page.dataset.pageIndex) : null,
  }
}
