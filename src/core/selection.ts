// What is selected on the page (T26.16), framework-free (ADR-004). A group lies on one page and in one layer:
// additions and pending redaction areas are never selected together.
import type { Box } from './foil'
import { isComment, isImage, isShape, isTextbox, type Overlay } from './model'
import type { Redaction } from './redactions'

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
export const selectionCount = (selection: Selection) => selectedIds(selection).length
export const isSelected = (selection: Selection, id: string) => selectedIds(selection).includes(id)

/** The anchor goes first, then the rest in order; one id is `one`, none is `none`. */
function fromIds(ids: readonly string[]): Selection {
  if (ids.length === 0) return NO_SELECTION
  if (ids.length === 1) return { kind: 'one', id: ids[0] }
  return { kind: 'many', ids: [...ids], anchor: ids[0] }
}

/** A frame drawn over the page selects what it caught. */
export const selectIds = (ids: readonly string[]): Selection => fromIds(ids)

/** Shift-click or a tap while picking: adds or takes away. Something on another page or in the other layer starts over with itself. */
export function toggleSelected(selection: Selection, id: string, lookup: (id: string) => Selectable | undefined): Selection {
  const item = lookup(id)
  if (!item) return selection
  const ids = selectedIds(selection)
  if (ids.includes(id)) return fromIds(ids.filter(other => other !== id))
  const first = ids.length ? lookup(ids[0]) : undefined
  if (!first || first.pageId !== item.pageId || first.layer !== item.layer) return selectOne(id)
  return fromIds([...ids, id])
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

const touches = (a: Box, b: Box) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/** A frame drawn over the page catches every box it touches. */
export const bandHits = (boxes: readonly { id: string; box: Box }[], band: Box): string[] =>
  boxes.filter(({ box }) => touches(box, band)).map(({ id }) => id)

/** What can be selected: textboxes, images, shapes (with signatures) and comments, and pending redaction areas apart. Freehand lines are not. */
export function selectableItems(overlays: readonly Overlay[], redactions: readonly Redaction[] = []): Selectable[] {
  return [
    ...overlays.filter(overlay => isTextbox(overlay) || isImage(overlay) || isShape(overlay) || isComment(overlay))
      .map(overlay => ({ id: overlay.id, pageId: overlay.pageId, layer: 'overlay' as const })),
    ...redactions.map(mark => ({ id: mark.id, pageId: mark.pageId, layer: 'redaction' as const })),
  ]
}
