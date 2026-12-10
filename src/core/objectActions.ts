// What a page object can do (T32.2): one entry per action for a list of ids, framework-free (ADR-004). It knows each kind's
// geometry (objectGeometry.ts) and passes every action on as one named command (ADR-002): the foil goes to the stack, pending
// areas to PendingRedactions. Each action says what is chosen afterwards (T32.3).
import { addOverlay, addOverlays, nudgeOverlay, removeOverlay, updateOverlay, type Command, type ImageChanges, type OverlayChanges, type ShapeKeyboardAction } from './commands'
import type { EditorStore } from './editorStore'
import { imageGeometry, type Bounds, type Corner } from './images/geometry'
import { isComment, isImage, isShape, isStroke, isTextbox, type Overlay, type StrokePoint } from './model'
import { carriedBox, changesOf, changesPage, groupStep, moved, resized, type CarryTarget, type ObjectLayer, type Step } from './objectGeometry'
import { carryCommand, duplicateGroup, moveGroup, removeGroup, restyleGroup, type GroupStyleChange } from './groupEdit'
import { clearOfPins, type SeenPin } from './commentPins'
import { rotateTextbox } from './textboxes'
import { placementAt, placeLabel, type Made, type PlaceSettings, type PlaceSpot, type PlaceTool } from './placing'
import { msg } from '../i18n'
import { pageSize } from './pages'
import type { PendingRedactions } from './pendingRedactions'
import type { Redaction } from './redactions'
import type { PageRect } from './rects'
import { shapeGeometry, type ShapeChanges } from './shapes'

/** What is chosen after an action: the same as before, nothing, or these objects on page `pageIndex`. */
export type AfterAction =
  | { kind: 'same' }
  /** Nothing of what was removed stays chosen; `pageIndex`: the page the removed objects stood on, `removed`: their ids,
   *  `comment`: the one removed was a comment (its focus follows its own case in the rule, E3). */
  | { kind: 'none'; pageIndex?: number; removed?: readonly string[]; comment?: boolean }
  /** `placed`: they were just set with this tool (Setzen); a textbox and a note then take their own field. */
  | { kind: 'chosen'; ids: readonly string[]; pageIndex: number; placed?: PlaceTool }

/** `done`: the action changed something (one command). */
export interface ActionResult { done: boolean; after: AfterAction }

const UNCHANGED: ActionResult = { done: false, after: { kind: 'same' } }
const same = (done: boolean): ActionResult => ({ done, after: { kind: 'same' } })

/** Where a removal was asked for: on the page (its bar, Delete), in the foil panel's list, or by Strg+X (T36). */
export type RemoveFrom = 'page' | 'foilPanel' | 'cut'

const REMOVE_LABEL = { page: undefined, foilPanel: 'objects.undo.removeFromFoil', cut: 'objects.undo.cut' } as const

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
    return (picked.items as readonly (Overlay | Redaction)[]).every(changesPage)
  }

  /** The box of those of them that may change pages, on their page: what a drag carries along. Null when none of them can go. */
  boxOf(ids: readonly string[], measured?: ReadonlyMap<string, PageRect>): PageRect | null {
    const picked = this.pick(ids)
    return picked ? carriedBox(picked.items, ids, measured) : null
  }

  /** How far of the wanted step they can go together, for the preview while dragging: the group stops as a whole at the edge. */
  step(ids: readonly string[], step: Step): Step {
    const picked = this.pick(ids), page = picked && this.sizeOf(picked.items[0].pageId)
    return picked && page ? groupStep(picked.items, step, page) : { dx: 0, dy: 0 }
  }

  /** A drag let go: one object by itself, several as a group that stops as a whole at the page edge. */
  move(ids: readonly string[], step: Step): ActionResult {
    const picked = this.pick(ids), page = picked && this.sizeOf(picked.items[0].pageId)
    if (!picked || !page || (step.dx === 0 && step.dy === 0)) return UNCHANGED
    if (picked.layer === 'redaction') {
      if (picked.items.length > 1) return same(this.pending.moveGroup(ids, step, page))
      return same(this.reshapeMark(moved(picked.items[0], step, page)))
    }
    const [sole] = picked.items
    if (picked.items.length === 1 && !isStroke(sole)) return same(this.run(placed(sole, moved(sole, step, page), (id, from, to) => updateOverlay(id, from, to, msg('objects.undo.move')))))
    return same(this.run(moveGroup(this.store.state.overlays, picked.items.map(item => item.id), step, page)))
  }

  /** Arrow keys: 1 point, 10 with Shift (V1); quick repeats on the same objects form one step. */
  nudge(ids: readonly string[], step: Step): ActionResult {
    const picked = this.pick(ids), page = picked && this.sizeOf(picked.items[0].pageId)
    if (!picked || !page) return UNCHANGED
    if (picked.layer === 'redaction') {
      if (picked.items.length > 1) return same(this.pending.moveGroup(ids, step, page))
      return same(this.reshapeMark(moved(picked.items[0], step, page)))
    }
    const [sole] = picked.items
    if (picked.items.length === 1 && !isStroke(sole)) return same(this.run(placed(sole, moved(sole, step, page), (id, from, to) => nudgeOverlay(id, from, to, 'move', msg('objects.undo.keyboardMove')))))
    return same(this.run(moveGroup(this.store.state.overlays, picked.items.map(item => item.id), step, page, true)))
  }

  /** One picture, shape or area by a corner; a signature keeps its proportions. */
  resize(id: string, corner: Corner, step: Step, by: ResizeBy): ActionResult {
    const picked = this.pick([id]), page = picked && this.sizeOf(picked.items[0].pageId)
    if (!picked || !page) return UNCHANGED
    if (picked.layer === 'redaction') return same(this.reshapeMark(resized(picked.items[0], corner, step, page)))
    const item = picked.items[0], next = resized(item, corner, step, page)
    if (next === item) return UNCHANGED
    const before = changesOf(item) as OverlayChanges, after = changesOf(next) as OverlayChanges
    if (JSON.stringify(before) === JSON.stringify(after)) return same(false)
    const label = msg('objects.undo.resize')
    return same(this.run(by === 'keys' ? nudgeOverlay(id, before, after, `resize:${corner}`, label) : updateOverlay(id, before, after, label)))
  }

  /** A picture's or shape's own edit (turning, its ends, the size fields, „Seitenverhältnis“): written only when it changed;
   *  by arrow keys (`keys`) quick repeats merge into one step. */
  reshape(id: string, next: ImageChanges | ShapeChanges, keys?: ShapeKeyboardAction): ActionResult {
    const item = this.store.state.overlays.find(overlay => overlay.id === id)
    const before = item && (isImage(item) ? imageGeometry(item) : isShape(item) ? shapeGeometry(item) : null)
    if (!before || JSON.stringify(before) === JSON.stringify(next)) return UNCHANGED
    return same(this.run(keys ? nudgeOverlay(id, before, next, keys) : updateOverlay(id, before, next, msg('objects.undo.reshape'))))
  }

  /** Deleted: one object, a group or areas, from the page or from the foil panel; what was removed is chosen no more. */
  remove(ids: readonly string[], from: RemoveFrom = 'page'): ActionResult {
    const picked = this.pick(ids)
    if (!picked) return UNCHANGED
    const pageIndex = this.pageIndexOf(ids)
    const removed = picked.items.map(item => item.id)
    const comment = picked.layer === 'overlay' && picked.items.length === 1 && isComment(picked.items[0])
    if (picked.layer === 'redaction') this.pending.remove(removed)
    else {
      const named = REMOVE_LABEL[from]
      if (picked.items.length === 1 && !isStroke(picked.items[0])) this.store.dispatch(removeOverlay(picked.items[0], msg(named ?? 'objects.undo.remove')))
      else this.store.dispatch(removeGroup(this.store.state.overlays, removed, named ? msg(named) : undefined))
    }
    return { done: true, after: { kind: 'none', ...(pageIndex < 0 ? {} : { pageIndex }), removed, ...(comment ? { comment } : {}) } }
  }

  /** A textbox or comment left empty (`typed`: its text as last typed, else as stored) is no object: it goes as its own step.
   *  The focus stays where the person went. */
  discardEmpty(id: string, typed?: string): ActionResult {
    const item = this.store.state.overlays.find(overlay => overlay.id === id)
    const text = item && (isTextbox(item) ? item.text : isComment(item) ? item.note : null)
    const empty = typeof text === 'string' && (typed ?? text).trim() === ''
    if (!item || !empty) return UNCHANGED
    this.store.dispatch(removeOverlay(item, msg(isComment(item) ? 'objects.undo.discardComment' : 'objects.undo.discardText')))
    return { done: true, after: { kind: 'none', removed: [id] } }
  }

  /** One style for shapes (fill, contour, width) and textboxes (font, size), alone or as a group; written only when it changed. */
  restyle(ids: readonly string[], change: GroupStyleChange): ActionResult {
    return same(this.run(restyleGroup(this.store.state.overlays, ids, change)))
  }

  /** A comment pin dropped at `to`: it keeps off the other pins of its page as they are seen (`seen`, E2). */
  movePin(id: string, to: StrokePoint, seen: SeenPin): ActionResult {
    const pin = this.store.state.overlays.find(overlay => overlay.id === id), page = pin && this.sizeOf(pin.pageId)
    if (!pin || !page || !isComment(pin)) return UNCHANGED
    const others = this.store.state.overlays.filter(overlay => isComment(overlay) && overlay.pageId === pin.pageId && overlay.id !== id) as StrokePoint[]
    const at = clearOfPins(to, others, page, seen)
    if (at.x === pin.x && at.y === pin.y) return UNCHANGED
    return same(this.run(updateOverlay(id, { x: pin.x, y: pin.y }, { x: at.x, y: at.y }, msg('objects.undo.movePin'))))
  }

  /** A textbox turned to `degrees` (by its grip, back to 0, or by arrow keys, whose quick repeats merge into one step). */
  turn(id: string, degrees: number, by: ResizeBy = 'drag'): ActionResult {
    const box = this.store.state.overlays.find(overlay => overlay.id === id)
    if (!box || !isTextbox(box)) return UNCHANGED
    const rotation = rotateTextbox(degrees)
    if (rotation === (box.rotation ?? 0)) return UNCHANGED
    const label = msg('objects.undo.turn')
    return same(this.run(by === 'keys' ? nudgeOverlay(id, { rotation: box.rotation }, { rotation }, 'rotate', label) : updateOverlay(id, { rotation: box.rotation }, { rotation }, label)))
  }

  /** Setzen (T33.2): what the tool makes at the spot, by pointer or by Enter, as one named step; afterwards it is chosen. */
  placeAt(tool: PlaceTool, spot: PlaceSpot, settings: PlaceSettings): ActionResult {
    const made = placementAt(tool, spot, settings)
    return made ? this.place(tool, made) : UNCHANGED
  }

  /** What a caller made (a drawn gesture, a picture, a paste, Textmarker over a selection) set as one named step. Afterwards
   *  what lies on its first page is chosen; a line of the pen chooses nothing, so drawing goes on. */
  place(tool: PlaceTool, made: Made): ActionResult {
    const items: readonly { id: string; pageId: string }[] = made.kind === 'overlay' ? made.overlays : made.marks
    // Made while its page went away (an image still loading, T35.3): nothing is placed on a page that is not there.
    const pages = new Set(this.store.state.pages?.map(page => page.id))
    if (!items.length || items.some(item => !pages.has(item.pageId))) return UNCHANGED
    if (made.kind === 'redaction') this.pending.add(made.marks)
    else {
      const label = placeLabel(tool, made.overlays.length)
      this.store.dispatch(made.overlays.length === 1 ? addOverlay(made.overlays[0], label) : addOverlays(made.overlays, label))
    }
    if (tool === 'pen') return same(true)
    const first = items[0].pageId
    const ids = items.filter(item => item.pageId === first).map(item => item.id)
    return { done: true, after: { kind: 'chosen', ids, pageIndex: this.store.state.pages?.findIndex(page => page.id === first) ?? -1, placed: tool } }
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

/** The command for an overlay moved to `after`; null when it did not move (at the page edge). */
function placed(before: Overlay, after: Overlay, write: (id: string, from: OverlayChanges, to: OverlayChanges) => Command): Command | null {
  const from = changesOf(before) as OverlayChanges, to = changesOf(after) as OverlayChanges
  return JSON.stringify(from) === JSON.stringify(to) ? null : write(before.id, from, to)
}
