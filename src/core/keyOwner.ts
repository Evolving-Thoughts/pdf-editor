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

/** The one list of page objects. Textbox, picture, shape, drawing, comment, pending area and form field; a signature is a shape, a stamp a picture, a Textmarker a shape. */
export const PAGE_OBJECTS: readonly PageObjectKind[] = [
  { attribute: 'data-textbox-id', element: '.textbox', focus: '.textbox-grip', takesText: true, stands: ['Textfeld', 'Symbol', 'Seitenbeschriftung'] },
  { attribute: 'data-image-id', element: '.image-overlay', focus: '', takesText: false, stands: ['Bild', 'Stempel'] },
  { attribute: 'data-shape-id', element: '.shape-overlay', focus: '', takesText: false, stands: ['Form', 'Unterschrift', 'Textmarker'] },
  { attribute: 'data-stroke-id', element: '.stroke-hit', focus: '', takesText: false, stands: ['Zeichnung'] },
  { attribute: 'data-comment-id', element: '.comment-pin', focus: '', takesText: true, stands: ['Kommentar'] },
  { attribute: 'data-redaction-id', element: '.redaction-overlay', focus: '', takesText: false, stands: ['Schwärzungsbereich'] },
  { attribute: 'data-field-id', element: '.field-overlay', focus: '', takesText: false, stands: ['Formularfeld'] },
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

/** What the UI tells about the element a pointer press reached, read from the DOM once (T32.1). */
export interface PressFacts {
  /** Inside a bar, popover or form field that sits over the page (a portal, or a field of the PDF's own form). */
  surface: boolean
  /** The page object the element belongs to: its kind's attribute and its id. */
  object: { attribute: string; id: string } | null
  /** On a control of its own (a grip, a button, a field) rather than the object's element; `text`: the object's text field. */
  control: 'none' | 'button' | 'text'
  /** The object is chosen alone and its text field takes typing. */
  typing: boolean
  /** The object is a member of the group shown on the page. */
  grouped: boolean
  tool: string
  touch: boolean
  /** The press's own point lies outside the element it reached (the browser moved a tap onto a button near by). */
  outside: boolean
}

/** Who a press belongs to. `control`: a grip or field of the object `id` (null: of no object, as „Schwärzen“ at a text selection). */
export type PressOwner =
  | { kind: 'surface' }
  | { kind: 'control'; id: string | null }
  | { kind: 'object'; id: string; object: PageObjectKind }
  /** A member of the group shown: the group moves, not the member alone. */
  | { kind: 'member'; id: string; object: PageObjectKind }
  | { kind: 'paper' }

/**
 * The one decision who a pointer press belongs to (T32.1): a bar or field over the page keeps it, then a control (a grip, a field
 * being typed in), then the object or the group it belongs to, then the paper. A touch beside a pin while commenting sets a new
 * pin: the browser moved that tap onto the pin, so the press's own point decides (T27.1).
 */
export function pressOwner(facts: PressFacts): PressOwner {
  if (facts.surface) return { kind: 'surface' }
  const kind = facts.object ? objectKind(facts.object.attribute) : null
  const id = facts.object?.id ?? null
  if (kind && id !== null && kind.attribute === 'data-comment-id' && facts.tool === 'comment' && facts.touch && facts.outside) return { kind: 'paper' }
  if (facts.control === 'button' || (facts.control === 'text' && (facts.typing || !kind))) return { kind: 'control', id }
  if (kind && id !== null) return facts.grouped ? { kind: 'member', id, object: kind } : { kind: 'object', id, object: kind }
  return { kind: 'paper' }
}

/** The press belongs to the object `id` itself or one of its grips: its own drag may start. */
export const pressReaches = (owner: PressOwner, id: string) =>
  (owner.kind === 'object' || owner.kind === 'control') && owner.id === id
