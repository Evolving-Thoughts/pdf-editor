// Dragging a page object or a group (T32.1): one mechanism with one explicit state, framework-free (ADR-004).
// It owns the threshold, the scroll compensation and the rules that cancel a drag; the views only say what a step changes.

/** What a drag depends on: when one of these changes under it, the drag is over without a change. */
export interface GestureScene {
  zoom: number
  version: number
  tool: string
  /** The object can still be edited. It may only become so right after the drag began. */
  active: boolean
}
export const sameScene = (start: GestureScene, now: GestureScene) =>
  now.active && start.zoom === now.zoom && start.version === now.version && start.tool === now.tool

export interface PointerSample {
  pointerId: number
  clientX: number
  clientY: number
  shiftKey: boolean
}

/** A press only becomes a drag past this many screen pixels: a click moves nothing (V1). */
export const DRAG_START_PX = 3

export interface GestureStep<Data> {
  data: Data
  /** Distance in page points since the press, y upwards, as if the page had not scrolled under the pointer. */
  dx: number
  dy: number
  /** The pointer as if the page had not scrolled under it. */
  sample: PointerSample
  scene: GestureScene
}

interface Press<Data> { start: PointerSample; scene: GestureScene; data: Data }

/** Ready · pressed (not yet past the threshold) · dragging · carrying over another page. */
export type DragState<Data> =
  | { kind: 'ready' }
  | { kind: 'pressed'; press: Press<Data> }
  | { kind: 'dragging'; press: Press<Data>; step: GestureStep<Data> }
  /** The pointer is over another page: letting go there carries the objects onto page `pageIndex`. */
  | { kind: 'carrying'; press: Press<Data>; step: GestureStep<Data>; pageIndex: number }

/** What a pointer move means for the view. */
export type DragMove<Data> =
  | { kind: 'none' }
  | { kind: 'preview'; step: GestureStep<Data> }
  | { kind: 'cancel' }

/** How a drag ended. `click`: let go without passing the threshold. */
export type DragEnd<Data> =
  | { kind: 'none' }
  | { kind: 'click'; data: Data }
  | { kind: 'cancel' }
  | { kind: 'commit'; step: GestureStep<Data> }
  | { kind: 'carry'; step: GestureStep<Data>; pageIndex: number }

export class ObjectDrag<Data> {
  private now: DragState<Data> = { kind: 'ready' }

  get state(): DragState<Data> { return this.now }

  /** Only one pointer at a time: a second press is refused while one runs. */
  press(sample: PointerSample, scene: GestureScene, data: Data): boolean {
    if (this.now.kind !== 'ready') return false
    this.now = { kind: 'pressed', press: { start: sample, scene, data } }
    return true
  }

  /** `scrolled`: CSS pixels the pages scrolled down since the press; the pointer has moved that far over the page. */
  move(sample: PointerSample, scene: GestureScene, scrolled = 0): DragMove<Data> {
    const now = this.now
    if (now.kind === 'ready' || now.press.start.pointerId !== sample.pointerId) return { kind: 'none' }
    if (!sameScene(now.press.scene, scene)) { this.cancel(); return { kind: 'cancel' } }
    if (now.kind === 'pressed' && !beyond(now.press.start, sample, scrolled)) return { kind: 'none' }
    const step = stepOf(now.press, sample, scrolled)
    this.now = now.kind === 'carrying' ? { ...now, step } : { kind: 'dragging', press: now.press, step }
    return { kind: 'preview', step }
  }

  /** The pointer is over another page (`pageIndex`) or back over its own (null). Only while dragging. */
  over(pageIndex: number | null): void {
    const now = this.now
    if (now.kind !== 'dragging' && now.kind !== 'carrying') return
    this.now = pageIndex === null ? { kind: 'dragging', press: now.press, step: now.step } : { kind: 'carrying', press: now.press, step: now.step, pageIndex }
  }

  /** Letting go: the drag is over either way. */
  release(sample: PointerSample, scene: GestureScene, scrolled = 0): DragEnd<Data> {
    const now = this.now
    if (now.kind === 'ready' || now.press.start.pointerId !== sample.pointerId) return { kind: 'none' }
    this.now = { kind: 'ready' }
    if (!sameScene(now.press.scene, scene)) return { kind: 'cancel' }
    if (now.kind === 'pressed' && !beyond(now.press.start, sample, scrolled)) return { kind: 'click', data: now.press.data }
    const step = stepOf(now.press, sample, scrolled)
    return now.kind === 'carrying' ? { kind: 'carry', step, pageIndex: now.pageIndex } : { kind: 'commit', step }
  }

  cancel(): void {
    this.now = { kind: 'ready' }
  }
}

const beyond = (start: PointerSample, sample: PointerSample, scrolled: number) =>
  Math.hypot(sample.clientX - start.clientX, sample.clientY + scrolled - start.clientY) >= DRAG_START_PX

function stepOf<Data>(press: Press<Data>, sample: PointerSample, scrolled: number): GestureStep<Data> {
  const { start, scene, data } = press
  const still = { ...sample, clientY: sample.clientY + scrolled }
  return { data, sample: still, scene, dx: (still.clientX - start.clientX) / scene.zoom, dy: (start.clientY - still.clientY) / scene.zoom }
}
