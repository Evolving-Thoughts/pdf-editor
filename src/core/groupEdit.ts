// Editing a selected group (T26.16): each action is one command on the stack (ADR-002), framework-free (ADR-004).
import type { Command } from './commands'
import { cloneOverlay, createId, isComment, isImage, isShape, isStroke, isTextbox, type EditorState, type Overlay, type OverlayFont, type Stroke, type StrokePoint } from './model'
import { strokeBox, type Box } from './foil'
import type { Bounds } from './images/geometry'
import { imageGeometry, moveImage } from './images/geometry'
import { moveShape, shapeGeometry } from './shapes'
import { moveComment } from './comments'
import { moveTextbox } from './overlayGesture'
import { moveRedaction, type Redaction } from './redactions'
import { PASTE_OFFSET } from './textboxes'

export interface Step { dx: number; dy: number }
export interface Delta extends Step { id: string }

/** As far as the outline stays on the page; a line already over the edge does not go further out. Its clips are in page points and go along. */
function moveStroke(stroke: Stroke, { dx, dy }: Step, page: Bounds): Stroke {
  if (!stroke.points.length) return stroke
  const box = strokeBox(stroke)
  const along = (want: number, start: number, size: number, room: number) =>
    Math.min(Math.max(want, Math.min(0, -start)), Math.max(0, room - start - size))
  const x = along(dx, box.x, box.width, page.width), y = along(dy, box.y, box.height, page.height)
  const shift = (point: StrokePoint) => ({ x: point.x + x, y: point.y + y })
  return { ...stroke, points: stroke.points.map(shift), ...(stroke.clips ? { clips: stroke.clips.map(polygon => polygon.map(shift)) } : {}) }
}

/** Moves one overlay, kept on the page like a move by hand. */
function moveOne(overlay: Overlay, { dx, dy }: Step, page: Bounds): Overlay {
  if (isStroke(overlay)) return moveStroke(overlay, { dx, dy }, page)
  if (isImage(overlay)) return { ...overlay, ...moveImage(imageGeometry(overlay), dx, dy, page) }
  if (isShape(overlay)) return { ...overlay, ...moveShape(shapeGeometry(overlay), dx, dy, page) }
  if (isComment(overlay)) return { ...overlay, ...moveComment(overlay, dx, dy, page) }
  if (isTextbox(overlay)) return { ...overlay, ...moveTextbox(overlay, dx, dy, page) }
  return overlay
}

const changed = (a: Overlay, b: Overlay) => JSON.stringify(a) !== JSON.stringify(b)

interface GroupData { key: string; before: Overlay[]; after: Overlay[]; time: number }

/** Replaces the given overlays (by id, in place) and back; the order of the list stays. */
function editOverlays(label: string, before: Overlay[], after: Overlay[]): Command & { group: GroupData } {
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

/** The largest part of the step every one of them can take: the group stops as a whole at the page edge. */
function commonStep(items: readonly { before: Step; after: Step }[], step: Step): Step {
  const axis = (want: number, moved: number[]) => want > 0 ? Math.min(want, ...moved) : want < 0 ? Math.max(want, ...moved) : 0
  return {
    dx: axis(step.dx, items.map(({ before, after }) => after.dx - before.dx)),
    dy: axis(step.dy, items.map(({ before, after }) => after.dy - before.dy)),
  }
}
const position = (overlay: Overlay): Step => {
  if (isStroke(overlay)) { const box = overlay.points.length ? strokeBox(overlay) : { x: 0, y: 0 }; return { dx: box.x, dy: box.y } }
  return 'x' in overlay ? { dx: overlay.x, dy: overlay.y } : { dx: 0, dy: 0 }
}

/** How far the group can go of the wanted step (for the preview while dragging). */
export function groupStep(overlays: readonly Overlay[], ids: readonly string[], step: Step, page: Bounds): Step {
  return commonStep(picked(overlays, ids).map(overlay => ({ before: position(overlay), after: position(moveOne(overlay, step, page)) })), step)
}

/** Drag or arrow keys on a group; `nudge`: rapid repeats on the same group form one undo step. Null when nothing can move. */
export function moveGroup(overlays: readonly Overlay[], ids: readonly string[], step: Step, page: Bounds, nudge = false): Command | null {
  const before = picked(overlays, ids)
  const common = groupStep(overlays, ids, step, page)
  if (common.dx === 0 && common.dy === 0) return null
  const after = before.map(overlay => moveOne(overlay, common, page))
  if (!after.some((overlay, index) => changed(overlay, before[index]))) return null
  if (!nudge) return editOverlays('Move group', before, after)
  const command = editOverlays('Keyboard move group', before, after)
  const key = before.map(overlay => overlay.id).join(' ')
  command.group.key = key
  command.merge = previous => {
    const prev = (previous as Command & { group?: GroupData }).group
    if (!prev || prev.key !== key || command.group.time - prev.time > NUDGE_MERGE_MS) return null
    if (JSON.stringify(prev.after) !== JSON.stringify(command.group.before)) return null
    const merged = editOverlays('Keyboard move group', prev.before, command.group.after)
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
  return editOverlays('Arrange group', moved, after.filter((_, index) => changed(before[index], after[index])))
}

export function removeGroup(overlays: readonly Overlay[], ids: readonly string[]): Command {
  const gone = new Set(ids)
  const removed = overlays.flatMap((overlay, index) => gone.has(overlay.id) ? [{ index, overlay: cloneOverlay(overlay) }] : [])
  return {
    label: 'Remove group',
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
      label: 'Duplicate group',
      apply: s => { s.overlays = [...s.overlays, ...copies.map(cloneOverlay)] },
      revert: s => { s.overlays = s.overlays.filter(overlay => !added.has(overlay.id)) },
    },
  }
}

export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'bottom'
export type SpreadAxis = 'horizontal' | 'vertical'
type Placed = { id: string; box: Box }

/** Distances found for whole units (a drawing by its outline) go to each of their members. */
export const unitDeltas = (deltas: readonly Delta[], units: readonly { key: string; ids: readonly string[] }[]): Delta[] =>
  deltas.flatMap(delta => (units.find(unit => unit.key === delta.id)?.ids ?? [delta.id]).map(id => ({ ...delta, id })))

const nonZero = (deltas: Delta[]) => deltas.filter(delta => Math.abs(delta.dx) > 1e-9 || Math.abs(delta.dy) > 1e-9)

/** Distances that line the boxes up at an edge or the middle of the whole group (page points, y upwards). */
export function alignDeltas(boxes: readonly Placed[], edge: AlignEdge): Delta[] {
  const left = Math.min(...boxes.map(({ box }) => box.x)), right = Math.max(...boxes.map(({ box }) => box.x + box.width))
  const bottom = Math.min(...boxes.map(({ box }) => box.y)), top = Math.max(...boxes.map(({ box }) => box.y + box.height))
  return nonZero(boxes.map(({ id, box }) => {
    if (edge === 'left') return { id, dx: left - box.x, dy: 0 }
    if (edge === 'right') return { id, dx: right - box.x - box.width, dy: 0 }
    if (edge === 'center') return { id, dx: (left + right) / 2 - (box.x + box.width / 2), dy: 0 }
    if (edge === 'top') return { id, dx: 0, dy: top - box.y - box.height }
    return { id, dx: 0, dy: bottom - box.y }
  }))
}

/** Equal gaps between neighbours; the two outermost stay. Needs three or more. */
export function distributeDeltas(boxes: readonly Placed[], axis: SpreadAxis): Delta[] {
  if (boxes.length < 3) return []
  const start = (box: Box) => axis === 'horizontal' ? box.x : box.y
  const size = (box: Box) => axis === 'horizontal' ? box.width : box.height
  const sorted = [...boxes].sort((a, b) => start(a.box) - start(b.box))
  const first = sorted[0].box, last = sorted[sorted.length - 1].box
  const span = start(last) + size(last) - start(first)
  const gap = (span - sorted.reduce((sum, { box }) => sum + size(box), 0)) / (sorted.length - 1)
  let at = start(first)
  const deltas = sorted.map(({ id, box }) => {
    const shift = at - start(box)
    at += size(box) + gap
    return axis === 'horizontal' ? { id, dx: shift, dy: 0 } : { id, dx: 0, dy: shift }
  })
  return nonZero(deltas)
}

/** What the group bar can change for all of them; `'mixed'` where they differ. */
export type GroupStyle =
  | { kind: 'none' }
  | { kind: 'text'; font: OverlayFont | 'mixed'; fontSize: number | 'mixed' }
  | { kind: 'shape'; strokeColor: string | null | 'mixed'; strokeWidth: number | 'mixed' }
export type GroupStyleChange = Partial<{ font: OverlayFont; fontSize: number; strokeColor: string | null; strokeWidth: number }>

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
    if (isShape(overlay)) return { ...overlay, ...('strokeColor' in change ? { strokeColor: change.strokeColor ?? null } : {}), ...(change.strokeWidth !== undefined ? { strokeWidth: change.strokeWidth } : {}) }
    return overlay
  })
  const moved = before.filter((overlay, index) => changed(overlay, after[index]))
  if (!moved.length) return null
  return editOverlays('Restyle group', moved, after.filter((_, index) => changed(before[index], after[index])))
}

const replaceMarks = (label: string, before: Redaction[] | undefined, after: Redaction[]): Command => {
  const from = structuredClone(before), to = structuredClone(after)
  return { label, apply: s => { s.redactions = structuredClone(to) }, revert: s => { s.redactions = structuredClone(from) } }
}

/** Pending areas move together and stop together at the page edge. */
export function redactionGroupStep(state: EditorState, ids: readonly string[], step: Step, page: Bounds): Step {
  const wanted = new Set(ids)
  return commonStep((state.redactions ?? []).filter(mark => wanted.has(mark.id)).map(mark => {
    const moved = moveRedaction(mark, step.dx, step.dy, page)
    return { before: { dx: mark.x, dy: mark.y }, after: { dx: moved.x, dy: moved.y } }
  }), step)
}

export function moveRedactionGroup(state: EditorState, ids: readonly string[], step: Step, page: Bounds): Command | null {
  const marks = state.redactions ?? [], wanted = new Set(ids)
  const common = redactionGroupStep(state, ids, step, page)
  if (common.dx === 0 && common.dy === 0) return null
  return replaceMarks('Move pending redactions', marks, marks.map(mark => wanted.has(mark.id) ? moveRedaction(mark, common.dx, common.dy, page) : mark))
}

export function removeRedactionGroup(state: EditorState, ids: readonly string[]): Command {
  const gone = new Set(ids), marks = state.redactions ?? []
  return replaceMarks('Remove pending redactions', marks, marks.filter(mark => !gone.has(mark.id)))
}
