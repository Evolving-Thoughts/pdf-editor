// Who a key press belongs to (T29.3): one decision for the whole editor, on a small description of the focused
// element instead of the DOM. The UI describes the focus (ui/focusPlace.ts) and routes the key to its owner.
// Framework-free (ADR-004).

/** Every kind of object on the page, with how the page marks its element and what takes the focus for it. */
export interface PageObjectKind {
  /** The data attribute carrying the object's id. */
  readonly attribute: string
  /** The element that stands for the object. */
  readonly element: string
  /** Within that element, what takes the focus (empty: the element itself). */
  readonly focus: string
  /** It takes text: a click or tap on it puts the focus in its text. */
  readonly takesText: boolean
  /** Which things of the foil it stands for (CONTEXT.md). */
  readonly stands: readonly string[]
}

/** The one list of page objects. Textbox, picture, shape, drawing, comment and pending area; a signature is a shape, a stamp a picture, a Textmarker a shape. */
export const PAGE_OBJECTS: readonly PageObjectKind[] = [
  { attribute: 'data-textbox-id', element: '.textbox', focus: '.textbox-grip', takesText: true, stands: ['Textfeld', 'Symbol', 'Seitenbeschriftung'] },
  { attribute: 'data-image-id', element: '.image-overlay', focus: '', takesText: false, stands: ['Bild', 'Stempel'] },
  { attribute: 'data-shape-id', element: '.shape-overlay', focus: '', takesText: false, stands: ['Form', 'Unterschrift', 'Textmarker'] },
  { attribute: 'data-stroke-id', element: '.stroke-hit', focus: '', takesText: false, stands: ['Zeichnung'] },
  { attribute: 'data-comment-id', element: '.comment-pin', focus: '', takesText: true, stands: ['Kommentar'] },
  { attribute: 'data-redaction-id', element: '.redaction-overlay', focus: '', takesText: false, stands: ['Schwärzungsbereich'] },
]

/** What the UI tells about the element that has the focus (or the target of a key press), read from the DOM once. */
export interface FocusFacts {
  /** An input, textarea, select or editable text. */
  editable: boolean
  /** Inside a dialog or a menu. */
  inDialog: boolean
  /** Some dialog is open anywhere (it takes the keys from what lies behind it). */
  dialogOpen: boolean
  /** Inside the Text ändern view. */
  inSourceText: boolean
  /** The page object the element belongs to (its element, grip or bar). */
  objectId: string | null
  /** On the frame of a group of chosen objects. */
  groupFrame: boolean
  /** Inside a bar (top bar, tab dock, floating bars). */
  inBar: boolean
  /** The page the element lies on, if any. */
  pageIndex: number | null
}

/** Who a key belongs to. */
export type KeyOwner =
  | { kind: 'dialog' }
  | { kind: 'field' }
  | { kind: 'sourceText' }
  /** `id` null: the frame of a group. */
  | { kind: 'object'; id: string | null }
  | { kind: 'bar' }
  /** A page, or nothing (the body). */
  | { kind: 'page'; pageIndex: number | null }

/** The one decision: a dialog or menu keeps every key, then a field, then Text ändern, then the object, the bar, the page. */
export function keyOwner(facts: FocusFacts): KeyOwner {
  if (facts.inDialog || facts.dialogOpen) return { kind: 'dialog' }
  if (facts.editable) return { kind: 'field' }
  if (facts.inSourceText) return { kind: 'sourceText' }
  if (facts.groupFrame) return { kind: 'object', id: null }
  if (facts.objectId !== null) return { kind: 'object', id: facts.objectId }
  if (facts.inBar) return { kind: 'bar' }
  return { kind: 'page', pageIndex: facts.pageIndex }
}

/** Single keys (tool letters, „?“, Enter to place) work everywhere except in fields, editable text, dialogs and menus. */
export function singleKeysApply(owner: KeyOwner): boolean {
  return owner.kind !== 'field' && owner.kind !== 'dialog'
}

/** Arrow keys and Delete reach what is chosen only while it, or its group's frame, has the focus. */
export function reachesChosen(owner: KeyOwner, chosen: readonly string[]): boolean {
  return owner.kind === 'object' && chosen.length > 0 && (owner.id === null || chosen.includes(owner.id))
}

/** Where on a page object a press landed: its text (or a pin, rim included), or the surface that drags it. */
export type PressPart = 'text' | 'dragSurface'

/** Where a click or tap on a page object puts the focus. A plain click on an object that takes text (comment pin, textbox text)
 *  goes into its text, on the pin's rim too. After a drag, on a drag surface and on every other object the focus goes to the
 *  object (a pin, a textbox's grip „Textfeld verschieben“), so the arrow keys move it (T28.1). */
export function clickFocus(kind: PageObjectKind, press: { part: PressPart; dragged: boolean }): 'text' | 'object' {
  return kind.takesText && !press.dragged && press.part === 'text' ? 'text' : 'object'
}

/** The kind of page object marked by `attribute`. */
export function objectKind(attribute: string): PageObjectKind {
  const kind = PAGE_OBJECTS.find(item => item.attribute === attribute)
  if (!kind) throw new Error(`Unbekanntes Seitenobjekt: ${attribute}`)
  return kind
}
