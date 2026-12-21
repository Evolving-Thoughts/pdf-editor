// The DOM side of T29.3: reads the facts about a focused element for the key decision in core/keyOwner.ts and finds
// the elements of page objects from the one list PAGE_OBJECTS.
import { PAGE_OBJECTS, pressOwner, type FocusFacts, type PageObjectKind, type PressOwner } from '../core/keyOwner'

/** Where typing goes: the one definition for every key handler. */
export const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const DIALOG = 'dialog, [role="menu"]'
const BAR = '.toolbar, [role="toolbar"], .floating-bar'

const ownerSelector = (kind: PageObjectKind) => `${kind.element}[${kind.attribute}]`
/** Every element that stands for a page object. */
export const PAGE_OBJECT = PAGE_OBJECTS.map(ownerSelector).join(', ')
export const OBJECT_ATTRIBUTES = PAGE_OBJECTS.map(kind => kind.attribute)

/** The kind and id of the page object the element belongs to, if it lies on a page of the document. */
function pageObjectOf(element: Element | null): { kind: PageObjectKind; id: string; element: HTMLElement } | null {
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
    // A drawing's own focus (PageView) stands for the drawing chosen with it, like the frame of a group.
    groupFrame: !!target?.closest('.pages .group-frame, .pages .ink-focus'),
    inBar: !!target?.closest(BAR),
    pageIndex: page ? Number(page.dataset.pageIndex) : null,
  }
}

/** Marks a bar or field that lies over the page: a press on it is its own (T32.1). Portals off the page are such surfaces anyway. */
export const PRESS_SURFACE = { 'data-press-surface': '' }
const CONTROL = 'button, input, textarea, select, [contenteditable]:not([contenteditable="false"])'

/** What the page knows about its own state while a press is read: the active tool, the group shown, the object being typed in. */
interface PressContext { tool: string; grouped?: (id: string) => boolean; typing?: (id: string) => boolean }

/** Who a pointer press belongs to (core/keyOwner.ts pressOwner), read from the element it reached. */
export function pressOf(event: { target: EventTarget | null; clientX: number; clientY: number; pointerType: string }, context: PressContext): PressOwner {
  const target = event.target instanceof Element ? event.target : null
  const page = target?.closest('.pages .page')
  const found = pageObjectOf(target)
  const control = target?.closest<HTMLElement>(CONTROL)
  const own = control && control !== found?.element ? control : null
  const box = found?.element.getBoundingClientRect()
  return pressOwner({
    surface: !page || !!target?.closest('[data-press-surface]'),
    object: found ? { attribute: found.kind.attribute, id: found.id } : null,
    control: !own ? 'none' : own.matches('textarea, input, [contenteditable]') ? 'text' : 'button',
    typing: !!found && !!context.typing?.(found.id),
    grouped: !!found && !!context.grouped?.(found.id),
    tool: context.tool,
    touch: event.pointerType === 'touch',
    outside: !!box && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom),
  })
}
