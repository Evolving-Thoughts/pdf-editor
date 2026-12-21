// What is selected on the page (T26.16), framework-free (ADR-004). A group lies on one page and in one layer:
// additions and pending redaction areas are never selected together.
import { inkGroups, type FoilItem } from './foil'
import type { PageRect, ScreenRect } from './rects'
import { isComment, isField, isImage, isShape, isStroke, isTextbox, isWatermark, type Overlay, type ShapeOverlay, type Stroke } from './model'
import type { Redaction } from './redactions'
import type { AfterAction } from './objectActions'

export type Selection =
  | { kind: 'none' }
  | { kind: 'one'; id: string }
  /** Two or more; `anchor` is the first one chosen, it fixes the page and the layer. */
  | { kind: 'many'; ids: readonly string[]; anchor: string }

export type SelectionLayer = 'overlay' | 'redaction'
export interface Selectable { id: string; pageId: string; layer: SelectionLayer }

export const NO_SELECTION: Selection = { kind: 'none' }

/** „Auswählen“ on touch: after a long press on an object, taps add and take away until „Fertig“. It belongs to one page. */
export type Picking = { kind: 'off' } | { kind: 'on'; pageId: string }
export const NOT_PICKING: Picking = { kind: 'off' }

export const selectOne = (id: string | null): Selection => id === null ? NO_SELECTION : { kind: 'one', id }

export function selectedIds(selection: Selection): readonly string[] {
  return selection.kind === 'none' ? [] : selection.kind === 'one' ? [selection.id] : selection.ids
}

/** The selected id when exactly one thing is selected. */
export const soleId = (selection: Selection): string | null => selection.kind === 'one' ? selection.id : null
export const isSelected = (selection: Selection, id: string) => selectedIds(selection).includes(id)

/** The anchor goes first, then the rest in order; one id is `one`, none is `none`. */
function fromIds(ids: readonly string[]): Selection {
  if (ids.length === 0) return NO_SELECTION
  if (ids.length === 1) return { kind: 'one', id: ids[0] }
  return { kind: 'many', ids: [...ids], anchor: ids[0] }
}

/** A frame drawn over the page selects what it caught. */
export const selectIds = (ids: readonly string[]): Selection => fromIds(ids)

/** Shift-click or a tap while picking adds or takes away; something on another page or in the other layer starts over with itself.
 *  Things that go together (the strokes of one drawing) are all added, or all taken away. */
export function toggleItems(selection: Selection, add: readonly string[], lookup: (id: string) => Selectable | undefined): Selection {
  const item = add.length ? lookup(add[0]) : undefined
  if (!item) return selection
  const ids = selectedIds(selection)
  if (add.every(id => ids.includes(id))) return fromIds(ids.filter(other => !add.includes(other)))
  const first = ids.length ? lookup(ids[0]) : undefined
  if (!first || first.pageId !== item.pageId || first.layer !== item.layer) return fromIds(add)
  return fromIds([...ids, ...add.filter(id => !ids.includes(id))])
}

/** Strg+A: everything of one layer on one page. */
export const selectAll = (items: readonly Selectable[], pageId: string, layer: SelectionLayer): Selection =>
  fromIds(items.filter(item => item.pageId === pageId && item.layer === layer).map(item => item.id))

/** Drops ids that are gone (deleted, undone); the same object back when nothing changed. */
export function pruneSelection(selection: Selection, exists: (id: string) => boolean): Selection {
  const ids = selectedIds(selection)
  const live = ids.filter(exists)
  return live.length === ids.length ? selection : fromIds(live)
}

const touches = (a: ScreenRect, b: ScreenRect) => a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom

/** A frame drawn over the page catches every box it touches. */
export const bandHits = (boxes: readonly { id: string; box: ScreenRect }[], band: ScreenRect): string[] =>
  boxes.filter(({ box }) => touches(box, band)).map(({ id }) => id)

/** What can be selected: textboxes, images, shapes (with signatures), freehand strokes and comments, and pending redaction areas apart.
 *  A watermark is changed in its dialog only (T39.8). */
export function selectableItems(overlays: readonly Overlay[], redactions: readonly Redaction[] = []): Selectable[] {
  return [
    ...overlays.filter(overlay => (isTextbox(overlay) && !isWatermark(overlay)) || isImage(overlay) || isShape(overlay) || isStroke(overlay) || isComment(overlay) || isField(overlay))
      .map(overlay => ({ id: overlay.id, pageId: overlay.pageId, layer: 'overlay' as const })),
    ...redactions.map(mark => ({ id: mark.id, pageId: mark.pageId, layer: 'redaction' as const })),
  ]
}

/** One thing to the person: an object, or a freehand drawing made of strokes written close together (as on the foil, T27.7). */
export interface SelectionUnit { key: string; ids: string[]; box?: PageRect }

const drawingsOf = (strokes: readonly Stroke[]) => inkGroups([...strokes])

/** What a press on this id selects: a stroke brings its whole drawing on its page, anything else itself. */
export function drawingIds(overlays: readonly Overlay[], id: string): string[] {
  const overlay = overlays.find(item => item.id === id)
  if (!overlay) return []
  if (!isStroke(overlay)) return [id]
  const strokes = overlays.filter((item): item is Stroke => isStroke(item) && item.pageId === overlay.pageId)
  const order = new Map(strokes.map((stroke, index) => [stroke.id, index]))
  const ids = drawingsOf(strokes).find(group => group.ids.includes(id))?.ids ?? [id]
  return [...ids].sort((a, b) => order.get(a)! - order.get(b)!)
}

/** Every stroke caught brings its drawing along (a frame, select all); each id once, in the order found. */
export function withDrawings(overlays: readonly Overlay[], ids: readonly string[]): string[] {
  const out: string[] = []
  for (const id of ids) for (const each of drawingIds(overlays, id)) if (!out.includes(each)) out.push(each)
  return out
}

/** The selection as the person sees it: each drawing among the chosen strokes is one, with its outline in page points. */
export function selectionUnits(overlays: readonly Overlay[], ids: readonly string[]): SelectionUnit[] {
  const chosen = ids.flatMap(id => overlays.find(item => item.id === id) ?? [])
  const strokes = chosen.filter(isStroke)
  const drawings = drawingsOf(strokes)
  const order = new Map(ids.map((id, index) => [id, index]))
  const units: SelectionUnit[] = []
  for (const overlay of chosen) {
    if (!isStroke(overlay)) { units.push({ key: overlay.id, ids: [overlay.id] }); continue }
    const drawing = drawings.find(group => group.ids.includes(overlay.id))
    if (!drawing || units.some(unit => unit.ids.includes(overlay.id))) continue
    const members = [...drawing.ids].sort((a, b) => order.get(a)! - order.get(b)!)
    units.push({ key: members[0], ids: members, box: drawing.bounds })
  }
  return units
}

/** The group frame stands for two or more, and for any drawing: a freehand line has no view of its own to show it is chosen. */
export const showsGroup = (selection: Selection, overlays: readonly Overlay[]) =>
  selection.kind === 'many' || (selection.kind === 'one' && overlays.some(overlay => overlay.id === selection.id && isStroke(overlay)))

/** What is chosen once an action is done (T32.3): the same, what it named (one, or a group of several), or – after a removal –
 *  what is left of the choice once the removed are gone (nothing, when the choice was what went). */
export function selectionAfter(current: Selection, after: AfterAction): Selection {
  if (after.kind === 'same') return current
  if (after.kind === 'chosen') return selectIds(after.ids)
  if (!after.removed) return NO_SELECTION
  const gone = new Set(after.removed)
  return pruneSelection(current, id => !gone.has(id))
}

/** The selection as it stands in the document now: ids that are gone (deleted, undone) leave it, the same object when none went. */
export function liveSelection(selection: Selection, overlays: readonly Overlay[], redactions: readonly Redaction[]): Selection {
  const live = new Set([...overlays.map(overlay => overlay.id), ...redactions.map(mark => mark.id)])
  return pruneSelection(selection, id => live.has(id))
}

/** Something selected stands on this page: the page stays drawn while scrolled away, so the selection keeps its view. */
export const holdsPage = (selection: Selection, overlays: readonly Overlay[], redactions: readonly Redaction[], pageId: string) =>
  overlays.some(overlay => isSelected(selection, overlay.id) && overlay.pageId === pageId) ||
  redactions.some(mark => isSelected(selection, mark.id) && mark.pageId === pageId)

/** One shape, or a group of shapes of one kind (the lines of one Textmarker): the shape bar edits them together. */
export function chosenShapes(selection: Selection, overlays: readonly Overlay[]): ShapeOverlay[] {
  const ids = selectedIds(selection), shapes = overlays.filter((o): o is ShapeOverlay => ids.includes(o.id) && isShape(o))
  return shapes.length === ids.length && shapes.every(shape => shape.shape === shapes[0].shape) ? shapes : []
}

/** „Auswählen“ belongs to one page: it ends when the choice moves on, by a removal from a page, by setting something, or by a
 *  choice on another page. An empty textbox or note that takes itself away does not end it (it names no page). */
export function pickingAfter(picking: Picking, after: AfterAction, pages: readonly { id: string }[] | undefined): Picking {
  if (picking.kind !== 'on' || after.kind === 'same') return picking
  const onPage = after.kind === 'chosen' ? pages?.[after.pageIndex]?.id : undefined
  const removedFromPage = after.kind === 'none' && (after.pageIndex !== undefined || !after.removed)
  const placed = after.kind === 'chosen' && !!after.placed
  return removedFromPage || placed || (onPage !== undefined && picking.pageId !== onPage) ? NOT_PICKING : picking
}

/** Every foil entry whose edit is chosen on the page: one, or all of a group (T27.7). */
export function chosenFoilKeys(items: readonly FoilItem[], selection: Selection): Set<string> {
  const ids = new Set(selectedIds(selection))
  return new Set(items.filter(item => item.target.type === 'redaction' ? ids.has(item.target.id)
    : item.target.type === 'overlay' && item.target.ids.some(id => ids.has(id))).map(item => item.key))
}
