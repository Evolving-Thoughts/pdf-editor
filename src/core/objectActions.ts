// What a page object can do (T32.2): one entry per action for a list of ids, framework-free (ADR-004). It knows each kind's
// geometry (objectGeometry.ts) and passes every action on as one named command (ADR-002): the foil goes to the stack, pending
// areas to PendingRedactions. Each action says what is chosen afterwards (T32.3).
import { nudgeOverlay, removeOverlay, updateOverlay, type Command, type ImageChanges, type OverlayChanges, type ShapeKeyboardAction } from './commands'
import type { EditorStore } from './editorStore'
import { imageGeometry, resizeImage, type Bounds, type Corner } from './images/geometry'
import { isImage, isShape, isStroke, type Overlay, type StrokePoint } from './model'
import { markChangesPage, moveMark, moveOverlay, overlayChangesPage, type ObjectLayer, type Step } from './objectGeometry'
import { carryCommand, type CarryTarget } from './pageCarry'
import { duplicateGroup, moveGroup, removeGroup } from './groupEdit'
import { pageSize } from './pages'
import type { PendingRedactions } from './pendingRedactions'
import { resizeRedaction, type Redaction } from './redactions'
import type { PageRect } from './rects'
import { resizeShape, shapeGeometry, type ShapeChanges } from './shapes'

/** What is chosen after an action: the same as before, nothing, or these objects on page `pageIndex`. */
export type AfterAction =
  | { kind: 'same' }
  /** Nothing is chosen; `pageIndex`: the page the removed objects stood on. */
  | { kind: 'none'; pageIndex?: number }
  | { kind: 'chosen'; ids: readonly string[]; pageIndex: number }

/** `done`: the action changed something (one command). */
export interface ActionResult { done: boolean; after: AfterAction }

const UNCHANGED: ActionResult = { done: false, after: { kind: 'same' } }
const same = (done: boolean): ActionResult => ({ done, after: { kind: 'same' } })

/** How a resize comes: a drag on a grip (one step), or arrow keys on it (quick repeats merge into one step). */
export type ResizeBy = 'drag' | 'keys'

/** The objects named by ids, on one layer: pending areas never mix with the foil (CONTEXT.md, Gruppe). */
type Picked =
  | { layer: 'overlay'; items: Overlay[] }
  | { layer: 'redaction'; items: Redaction[] }

export class PageObjects {
  private readonly store: EditorStore
  private readonly pending: PendingRedactions

  constructor(store: EditorStore, pending: PendingRedactions) {
    this.store = store
    this.pending = pending
  }

  /** The layer the objects lie on; null when none of them exists. */
  layerOf(ids: readonly string[]): ObjectLayer | null {
    return this.pick(ids)?.layer ?? null
  }

  /** Whether the objects may change pages: Textmarker, page labels and areas tied to text may not, a group only when all may. */
  canChangePage(ids: readonly string[]): boolean {
    const picked = this.pick(ids)
    if (!picked) return false
    return picked.layer === 'redaction' ? picked.items.every(markChangesPage) : picked.items.every(overlayChangesPage)
  }

  /** A drag let go: one object by itself, several as a group that stops as a whole at the page edge. */
  move(ids: readonly string[], step: Step): ActionResult {
    const picked = this.pick(ids), page = picked && this.sizeOf(picked.items[0].pageId)
    if (!picked || !page || (step.dx === 0 && step.dy === 0)) return UNCHANGED
    if (picked.layer === 'redaction') {
      if (picked.items.length > 1) return same(this.pending.moveGroup(ids, step, page))
      return same(this.reshapeMark(moveMark(picked.items[0], step, page)))
    }
    const [sole] = picked.items
    if (picked.items.length === 1 && !isStroke(sole)) return same(this.run(placed(sole, moveOverlay(sole, step, page), updateOverlay)))
    return same(this.run(moveGroup(this.store.state.overlays, picked.items.map(item => item.id), step, page)))
  }

  /** Arrow keys: 1 point, 10 with Shift (V1); quick repeats on the same objects form one step. */
  nudge(ids: readonly string[], step: Step): ActionResult {
    const picked = this.pick(ids), page = picked && this.sizeOf(picked.items[0].pageId)
    if (!picked || !page) return UNCHANGED
    if (picked.layer === 'redaction') {
      if (picked.items.length > 1) return same(this.pending.moveGroup(ids, step, page))
      return same(this.reshapeMark(moveMark(picked.items[0], step, page)))
    }
    const [sole] = picked.items
    if (picked.items.length === 1 && !isStroke(sole)) return same(this.run(placed(sole, moveOverlay(sole, step, page), (id, from, to) => nudgeOverlay(id, from, to))))
    return same(this.run(moveGroup(this.store.state.overlays, picked.items.map(item => item.id), step, page, true)))
  }

  /** One picture, shape or area by a corner; a signature keeps its proportions. */
  resize(id: string, corner: Corner, step: Step, by: ResizeBy): ActionResult {
    const picked = this.pick([id]), page = picked && this.sizeOf(picked.items[0].pageId)
    if (!picked || !page) return UNCHANGED
    if (picked.layer === 'redaction') return same(this.reshapeMark(resizeRedaction(picked.items[0], corner, step.dx, step.dy, page)))
    const item = picked.items[0]
    const write = (before: OverlayChanges, after: OverlayChanges): Command | null => JSON.stringify(before) === JSON.stringify(after) ? null
      : by === 'keys' ? nudgeOverlay(id, before, after, `resize:${corner}`) : updateOverlay(id, before, after)
    if (isImage(item)) { const before = imageGeometry(item); return same(this.run(write(before, resizeImage(before, corner, step.dx, step.dy, page)))) }
    if (isShape(item)) { const before = shapeGeometry(item); return same(this.run(write(before, resizeShape(before, corner, step.dx, step.dy, page, item.shape === 'signature')))) }
    return UNCHANGED
  }

  /** A picture's or shape's own edit (turning, its ends, the size fields, „Seitenverhältnis“): written only when it changed;
   *  by arrow keys (`keys`) quick repeats merge into one step. */
  reshape(id: string, next: ImageChanges | ShapeChanges, keys?: ShapeKeyboardAction): ActionResult {
    const item = this.store.state.overlays.find(overlay => overlay.id === id)
    const before = item && (isImage(item) ? imageGeometry(item) : isShape(item) ? shapeGeometry(item) : null)
    if (!before || JSON.stringify(before) === JSON.stringify(next)) return UNCHANGED
    return same(this.run(keys ? nudgeOverlay(id, before, next, keys) : updateOverlay(id, before, next)))
  }

  /** Deleted: one object, a group or areas; nothing is chosen afterwards. */
  remove(ids: readonly string[]): ActionResult {
    const picked = this.pick(ids)
    if (!picked) return UNCHANGED
    const pageIndex = this.pageIndexOf(ids)
    if (picked.layer === 'redaction') this.pending.remove(picked.items.map(item => item.id))
    else if (picked.items.length === 1 && !isStroke(picked.items[0])) this.store.dispatch(removeOverlay(picked.items[0]))
    else this.store.dispatch(removeGroup(this.store.state.overlays, picked.items.map(item => item.id)))
    return { done: true, after: pageIndex < 0 ? { kind: 'none' } : { kind: 'none', pageIndex } }
  }

  /** Copies of foil objects one step down and to the right; afterwards the copies are chosen, a group when there are several. */
  duplicate(ids: readonly string[]): ActionResult {
    const picked = this.pick(ids), page = picked && this.sizeOf(picked.items[0].pageId)
    if (!picked || !page || picked.layer !== 'overlay') return UNCHANGED
    const { command, ids: copies } = duplicateGroup(this.store.state.overlays, picked.items.map(item => item.id), page)
    this.store.dispatch(command)
    return { done: true, after: { kind: 'chosen', ids: copies, pageIndex: this.pageIndexOf(copies) } }
  }

  /** Onto page `pageIndex`, as one step; afterwards the objects are chosen there. Refused when they may not change pages. */
  carry(ids: readonly string[], pageIndex: number, options: { at?: StrokePoint; measured?: ReadonlyMap<string, PageRect> } = {}): ActionResult {
    const page = this.store.state.pages?.[pageIndex], picked = this.pick(ids)
    if (!page || !picked || !this.canChangePage(ids)) return UNCHANGED
    const target: CarryTarget = { pageId: page.id, page: pageSize(page), at: options.at }
    if (picked.layer === 'redaction') {
      if (!this.pending.carry(ids, target)) return UNCHANGED
    } else {
      const command = carryCommand(this.store.state, ids, target, options.measured)
      if (!command) return UNCHANGED
      this.store.dispatch(command)
    }
    const items: readonly { id: string; pageId: string }[] = picked.layer === 'redaction' ? this.store.state.redactions ?? [] : this.store.state.overlays
    const moved = ids.filter(id => items.some(item => item.id === id && item.pageId === page.id))
    return { done: true, after: { kind: 'chosen', ids: moved, pageIndex } }
  }

  /** The page index the objects stand on, or -1. */
  pageIndexOf(ids: readonly string[]): number {
    const picked = this.pick(ids)
    return picked ? this.store.state.pages?.findIndex(page => page.id === picked.items[0].pageId) ?? -1 : -1
  }

  private pick(ids: readonly string[]): Picked | null {
    const wanted = new Set(ids)
    const marks = (this.store.state.redactions ?? []).filter(mark => wanted.has(mark.id))
    if (marks.length) return { layer: 'redaction', items: marks }
    const overlays = this.store.state.overlays.filter(overlay => wanted.has(overlay.id))
    return overlays.length ? { layer: 'overlay', items: overlays } : null
  }

  private sizeOf(pageId: string): Bounds | null {
    const page = this.store.state.pages?.find(candidate => candidate.id === pageId)
    return page ? pageSize(page) : null
  }

  private reshapeMark(next: Redaction): boolean {
    const before = this.store.getVersion()
    this.pending.reshape(next)
    return this.store.getVersion() !== before
  }

  private run(command: Command | null): boolean {
    if (!command) return false
    this.store.dispatch(command)
    return true
  }
}

/** What a move changes of an overlay: a picture's or shape's geometry, a pin's or textbox's anchor. */
function placeOf(overlay: Overlay): OverlayChanges {
  if (isImage(overlay)) return imageGeometry(overlay)
  if (isShape(overlay)) return shapeGeometry(overlay)
  const { x, y } = overlay as { x: number; y: number }
  return { x, y }
}

/** The command for an overlay moved to `after`; null when it did not move (at the page edge). */
function placed(before: Overlay, after: Overlay, write: (id: string, from: OverlayChanges, to: OverlayChanges) => Command): Command | null {
  const from = placeOf(before), to = placeOf(after)
  return JSON.stringify(from) === JSON.stringify(to) ? null : write(before.id, from, to)
}
