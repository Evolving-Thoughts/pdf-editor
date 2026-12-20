// Command stack for unlimited undo/redo (ADR-002).
// Every state change goes through a reversible Command; no direct mutations
// from the UI. A running gesture is only a preview in its view.
// Commands replace the overlay list and changed overlays: views compare by reference.
import type { CommentOverlay, EditorState, FieldOverlay, ImageOverlay, Overlay, Textbox } from './model'
import type { ShapeChanges } from './shapes'
import { cloneOverlay, isMarker, isStroke } from './model'
import { msg, type Msg, type Text } from '../i18n'

export interface Command {
  /** The undo step's name; a `Msg` here, some older steps still name themselves in a plain string. */
  readonly label: Text
  apply(state: EditorState): void
  revert(state: EditorState): void
  /**
   * Optionally absorb the previous top-of-stack command (already applied)
   * into this one, returning the combined command. Used to coalesce rapid
   * repeats like arrow-key nudges into a single undo step.
   */
  merge?(previous: Command): Command | null
}

export class CommandStack {
  private readonly state: EditorState
  private done: Command[] = []
  private undone: Command[] = []

  constructor(state: EditorState) {
    this.state = state
  }

  get canUndo(): boolean {
    return this.done.length > 0
  }

  get canRedo(): boolean {
    return this.undone.length > 0
  }

  /** The label of the step Rückgängig would undo next. */
  get undoLabel(): Text | null {
    return this.done[this.done.length - 1]?.label ?? null
  }

  /** The label of the step Wiederholen would redo next. */
  get redoLabel(): Text | null {
    return this.undone[this.undone.length - 1]?.label ?? null
  }

  execute(command: Command): void {
    command.apply(this.state)
    const previous = this.done[this.done.length - 1]
    const merged = previous && command.merge ? command.merge(previous) : null
    if (merged) this.done[this.done.length - 1] = merged
    else this.done.push(command)
    this.undone = []
  }

  undo(): Command | null {
    const command = this.done.pop()
    if (!command) return null
    command.revert(this.state)
    this.undone.push(command)
    return command
  }

  redo(): Command | null {
    const command = this.undone.pop()
    if (!command) return null
    command.apply(this.state)
    this.done.push(command)
    return command
  }
}

export function addOverlay(overlay: Overlay, label: Msg): Command {
  const snapshot = cloneOverlay(overlay)
  return {
    label,
    apply: (s) => {
      s.overlays = [...s.overlays, cloneOverlay(snapshot)]
    },
    revert: (s) => {
      s.overlays = s.overlays.filter((o) => o.id !== snapshot.id)
    },
  }
}

/** Several new overlays at the end of the list as one named step (Textmarker from a selection, a cover with its textbox). */
export function addOverlays(added: readonly Overlay[], label: Msg): Command {
  const snapshot = added.map(cloneOverlay), ids = new Set(added.map(overlay => overlay.id))
  return {
    label,
    apply: (s) => { s.overlays = [...s.overlays, ...snapshot.map(cloneOverlay)] },
    revert: (s) => { s.overlays = s.overlays.filter((o) => !ids.has(o.id)) },
  }
}

/** The whole overlay list from `before` to `after` and back, as one step with its own name (E4: no step borrows another's name). */
export function swapOverlays(label: Msg, before: readonly Overlay[], after: readonly Overlay[]): Command {
  const beforeSnapshot = before.map(cloneOverlay)
  const afterSnapshot = after.map(cloneOverlay)
  return {
    label,
    apply: (s) => {
      s.overlays = afterSnapshot.map(cloneOverlay)
    },
    revert: (s) => {
      s.overlays = beforeSnapshot.map(cloneOverlay)
    },
  }
}

/** One completed eraser gesture: only the eraser uses this (E4, checked by `tests/core/commandNames.test.ts`). */
export function replaceOverlays(before: Overlay[], after: Overlay[]): Command {
  return swapOverlays(msg('objects.undo.erase'), before, after)
}

/** Removes only this document's freehand drawing as one undo step. */
export function clearDrawing(overlays: Overlay[]): Command {
  return swapOverlays(msg('objects.undo.clearDrawing'), overlays, overlays.filter((overlay) => !isStroke(overlay) && !isMarker(overlay)))
}

export function removeOverlay(overlay: Overlay, label: Msg): Command {
  const snapshot = cloneOverlay(overlay)
  // Captured in apply: undo must restore the exact prior state, including
  // the overlay's position in the array (stacking/paint order, hit targets).
  let index = -1
  return {
    label,
    apply: (s) => {
      index = s.overlays.findIndex((o) => o.id === snapshot.id)
      s.overlays = s.overlays.filter((o) => o.id !== snapshot.id)
    },
    revert: (s) => {
      const restored = cloneOverlay(snapshot)
      const at = index >= 0 && index <= s.overlays.length ? index : s.overlays.length
      s.overlays = [...s.overlays.slice(0, at), restored, ...s.overlays.slice(at)]
    },
  }
}

/** Source data is immutable; edits only change geometry and proportion locking. */
export type ImageChanges = Pick<ImageOverlay, 'x' | 'y' | 'width' | 'height' | 'lockAspectRatio' | 'rotation'>
export type OverlayChanges = Partial<Textbox> | ImageChanges | ShapeChanges | Partial<Pick<CommentOverlay, 'x' | 'y' | 'note'>> | Partial<Pick<FieldOverlay, 'x' | 'y' | 'width' | 'height' | 'name' | 'value'>>

export function updateOverlay(id: string, before: OverlayChanges, after: OverlayChanges, label: Msg): Command {
  const from = { ...before }, to = { ...after }
  const patch = (state: EditorState, changes: OverlayChanges) => {
    state.overlays = state.overlays.map((o) => (o.id === id ? ({ ...o, ...changes } as Overlay) : o))
  }
  return { label, apply: (s) => patch(s, to), revert: (s) => patch(s, from) }
}

/** Repeats within this gap merge into one undo step. */
const NUDGE_MERGE_MS = 1000

type ImageKeyboardAction = 'move' | 'rotate' | 'resize:nw' | 'resize:ne' | 'resize:sw' | 'resize:se'
export type ShapeKeyboardAction = ImageKeyboardAction | 'endpoint:start' | 'endpoint:end'
interface NudgeData { id: string; action: ShapeKeyboardAction; before: OverlayChanges; after: OverlayChanges; time: number }

/** Keyboard edit: rapid repeats on one overlay and action form one undo step. */
export function nudgeOverlay(id: string, before: OverlayChanges, after: OverlayChanges, action: ShapeKeyboardAction = 'move', label: Msg = msg('objects.undo.keyboardEdit')): Command {
  const own: NudgeData = { id, action, before: { ...before }, after: { ...after }, time: Date.now() }
  const command: Command & { nudge: NudgeData } = {
    ...updateOverlay(id, own.before, own.after, label),
    label,
    nudge: own,
    merge(previous) {
      const prev = (previous as Command & { nudge?: NudgeData }).nudge
      if (!prev || prev.id !== id || prev.action !== action || own.time - prev.time > NUDGE_MERGE_MS) return null
      if (JSON.stringify(prev.after) !== JSON.stringify(own.before)) return null
      return nudgeOverlay(id, prev.before, own.after, action, label)
    },
  }
  return command
}
