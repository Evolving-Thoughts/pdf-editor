// Editing a selected group (T26.16) and carrying objects onto another page (T31.2): each action is one command on the stack
// (ADR-002), framework-free (ADR-004). Where things go is objectGeometry.ts; here only what the stack keeps of it.
import type { Command } from './commands'
import { cloneOverlay, createId, isShape, isTextbox, type EditorState, type Overlay, type OverlayFont } from './model'
import type { PageRect } from './rects'
import type { Bounds } from './images/geometry'
import { carried, groupStep, moved as moveOne, type CarryTarget, type Delta, type Step } from './objectGeometry'
import { PASTE_OFFSET } from './textboxes'
import { msg, type Msg } from '../i18n'

const changed = (a: Overlay, b: Overlay) => JSON.stringify(a) !== JSON.stringify(b)

interface GroupData { key: string; before: Overlay[]; after: Overlay[]; time: number }

/** Replaces the given overlays (by id, in place) and back; the order of the list stays. */
function editOverlays(label: Msg, before: Overlay[], after: Overlay[]): Command & { group: GroupData } {
  const from = before.map(cloneOverlay), to = after.map(cloneOverlay)
  const patch = (state: EditorState, next: Overlay[]) => {
    const byId = new Map(next.map(overlay => [overlay.id, overlay]))
    state.overlays = state.overlays.map(overlay => byId.has(overlay.id) ? cloneOverlay(byId.get(overlay.id)!) : overlay)
  }
  return { label, apply: s => patch(s, to), revert: s => patch(s, from), group: { key: '', before: from, after: to, time: Date.now() } }
}

const NUDGE_MERGE_MS = 1000
const picked = (overlays: readonly Overlay[], ids: readonly string[]) => {
  const wanted = new Set(ids)
  return overlays.filter(overlay => wanted.has(overlay.id))
}

/** Drag or arrow keys on a group; `nudge`: rapid repeats on the same group form one undo step. Null when nothing can move. */
export function moveGroup(overlays: readonly Overlay[], ids: readonly string[], step: Step, page: Bounds, nudge = false): Command | null {
  const before = picked(overlays, ids)
  const common = groupStep(before, step, page)
  if (common.dx === 0 && common.dy === 0) return null
  const after = before.map(overlay => moveOne(overlay, common, page))
  if (!after.some((overlay, index) => changed(overlay, before[index]))) return null
  if (!nudge) return editOverlays(msg('objects.undo.moveGroup'), before, after)
  const command = editOverlays(msg('objects.undo.keyboardMoveGroup'), before, after)
  const key = before.map(overlay => overlay.id).join(' ')
  command.group.key = key
  command.merge = previous => {
    const prev = (previous as Command & { group?: GroupData }).group
    if (!prev || prev.key !== key || command.group.time - prev.time > NUDGE_MERGE_MS) return null
    if (JSON.stringify(prev.after) !== JSON.stringify(command.group.before)) return null
    const merged = editOverlays(msg('objects.undo.keyboardMoveGroup'), prev.before, command.group.after)
    merged.group.key = key
    merged.merge = command.merge
    return merged
  }
  return command
}

/** Each by its own distance (aligning, spreading); each stays on the page. */
export function shiftGroup(overlays: readonly Overlay[], deltas: readonly Delta[], page: Bounds): Command | null {
  const byId = new Map(deltas.map(delta => [delta.id, delta]))
  const before = picked(overlays, deltas.map(delta => delta.id))
  const after = before.map(overlay => moveOne(overlay, byId.get(overlay.id)!, page))
  const moved = before.filter((overlay, index) => changed(overlay, after[index]))
  if (!moved.length) return null
  return editOverlays(msg('objects.undo.arrangeGroup'), moved, after.filter((_, index) => changed(before[index], after[index])))
}

export function removeGroup(overlays: readonly Overlay[], ids: readonly string[], label: Msg = msg('objects.undo.removeGroup')): Command {
  const gone = new Set(ids)
  const removed = overlays.flatMap((overlay, index) => gone.has(overlay.id) ? [{ index, overlay: cloneOverlay(overlay) }] : [])
  return {
    label,
    apply: s => { s.overlays = s.overlays.filter(overlay => !gone.has(overlay.id)) },
    revert: s => {
      const list = [...s.overlays]
      for (const { index, overlay } of removed) list.splice(Math.min(index, list.length), 0, cloneOverlay(overlay))
      s.overlays = list
    },
  }
}

/** Copies one step down and to the right, like pasting a textbox (T22). Returns the new ids for the selection. */
export function duplicateGroup(overlays: readonly Overlay[], ids: readonly string[], page: Bounds, newId: () => string = createId): { command: Command; ids: string[] } {
  const copies = picked(overlays, ids).map(overlay => {
    const copy = { ...cloneOverlay(overlay), id: newId() } as Overlay
    if (isTextbox(copy)) { delete copy.labelGroup; delete copy.label }
    return moveOne(copy, { dx: PASTE_OFFSET, dy: -PASTE_OFFSET }, page)
  })
  const added = new Set(copies.map(copy => copy.id))
  return {
    ids: copies.map(copy => copy.id),
    command: {
      label: msg('objects.undo.duplicateGroup'),
      apply: s => { s.overlays = [...s.overlays, ...copies.map(cloneOverlay)] },
      revert: s => { s.overlays = s.overlays.filter(overlay => !added.has(overlay.id)) },
    },
  }
}

/** What the group bar can change for all of them; `'mixed'` where they differ. */
export type GroupStyle =
  | { kind: 'none' }
  | { kind: 'text'; font: OverlayFont | 'mixed'; fontSize: number | 'mixed' }
  | { kind: 'shape'; strokeColor: string | null | 'mixed'; strokeWidth: number | 'mixed' }
/** A style change for textboxes (font, size) and shapes (fill, contour, width); what a kind does not have it keeps. */
export type GroupStyleChange = Partial<{ font: OverlayFont; fontSize: number; fill: string | null; strokeColor: string | null; strokeWidth: number }>

const shared = <T>(values: T[]): T | 'mixed' => values.every(value => value === values[0]) ? values[0] : 'mixed'

/** Text settings when all are textboxes (not symbols), contour when all are drawn shapes (no marker, no signature). */
export function groupStyle(overlays: readonly Overlay[]): GroupStyle {
  if (!overlays.length) return { kind: 'none' }
  const texts = overlays.filter(isTextbox)
  if (texts.length === overlays.length && texts.every(box => box.font !== 'zapfdingbats'))
    return { kind: 'text', font: shared(texts.map(box => box.font)), fontSize: shared(texts.map(box => box.fontSize)) }
  const shapes = overlays.filter(isShape)
  if (shapes.length === overlays.length && shapes.every(item => item.shape !== 'signature' && item.shape !== 'marker'))
    return { kind: 'shape', strokeColor: shared(shapes.map(item => item.strokeColor)), strokeWidth: shared(shapes.map(item => item.strokeWidth)) }
  return { kind: 'none' }
}

export function restyleGroup(overlays: readonly Overlay[], ids: readonly string[], change: GroupStyleChange): Command | null {
  const before = picked(overlays, ids)
  const after = before.map(overlay => {
    if (isTextbox(overlay)) {
      const next = { ...overlay }
      if (change.font !== undefined) { next.font = change.font; if (change.font === 'caveat') next.italic = false }
      if (change.fontSize !== undefined) next.fontSize = change.fontSize
      return next
    }
    if (isShape(overlay)) return { ...overlay, ...('fill' in change ? { fill: change.fill ?? null } : {}), ...('strokeColor' in change ? { strokeColor: change.strokeColor ?? null } : {}), ...(change.strokeWidth !== undefined ? { strokeWidth: change.strokeWidth } : {}) }
    return overlay
  })
  const moved = before.filter((overlay, index) => changed(overlay, after[index]))
  if (!moved.length) return null
  return editOverlays(msg('objects.undo.restyle'), moved, after.filter((_, index) => changed(before[index], after[index])))
}

/** The undo name: „Auf Seite 3 verschieben“. */
export const carryLabel = (pageNumber: number): Msg => msg('objects.undo.carry', pageNumber)

/** One step: the overlays change pages and places; undo puts them back where they were, in the same paint order. */
export function carryCommand(state: EditorState, ids: readonly string[], target: CarryTarget, measured?: ReadonlyMap<string, PageRect>): Command | null {
  const after = carried(state.overlays, ids, target, measured)
  if (!after) return null
  const byId = new Map(state.overlays.map(overlay => [overlay.id, cloneOverlay(overlay)]))
  const before = after.map(overlay => byId.get(overlay.id)!)
  const patch = (s: EditorState, next: readonly Overlay[]) => {
    const swap = new Map(next.map(overlay => [overlay.id, overlay]))
    s.overlays = s.overlays.map(overlay => swap.has(overlay.id) ? cloneOverlay(swap.get(overlay.id)!) : overlay)
  }
  const pageNumber = (state.pages?.findIndex(page => page.id === target.pageId) ?? -1) + 1
  return { label: carryLabel(pageNumber), apply: s => patch(s, after), revert: s => patch(s, before) }
}
