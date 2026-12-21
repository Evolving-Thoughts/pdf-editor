// Central editor store: holds the document overlay state and the command
// stack (ADR-002). Framework-free; the UI subscribes and re-renders.
import { CommandStack, type Command } from './commands'
import { assignEditorState, type EditorState } from './model'
import { TypedText } from './typedText'
import type { Text } from '../i18n'

export class EditorStore {
  readonly state: EditorState = { overlays: [] }
  /** Typed but not yet committed; changes here are no edits and do not notify the store's listeners. */
  readonly typed = new TypedText()
  private stack = new CommandStack(this.state)
  private listeners = new Set<() => void>()
  private version = 0

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = (): number => this.version
  private derived = new Map<string, { version: number; value: unknown }>()

  /** A value worked out from the state, kept until the next change: for views that read it on every render. */
  derive<T>(key: string, compute: (state: EditorState) => T): T {
    const hit = this.derived.get(key)
    if (hit && hit.version === this.version) return hit.value as T
    const value = compute(this.state)
    this.derived.set(key, { version: this.version, value })
    return value
  }

  get canUndo(): boolean {
    return this.stack.canUndo
  }

  get canRedo(): boolean {
    return this.stack.canRedo
  }

  get undoLabel(): Text | null {
    return this.stack.undoLabel
  }

  get redoLabel(): Text | null {
    return this.stack.redoLabel
  }

  dispatch(command: Command): void {
    this.stack.execute(command)
    this.notify()
  }

  undo(): void {
    if (this.stack.undo()) this.notify()
  }

  redo(): void {
    if (this.stack.redo()) this.notify()
  }

  /** Clears all overlays and history, e.g. when a new document is loaded. */
  reset(): void {
    assignEditorState(this.state, { overlays: [] })
    this.stack = new CommandStack(this.state)
    this.notify()
  }

  /** Replaces everything with a stored draft's state and clears history. */
  restore(state: EditorState): void {
    assignEditorState(this.state, state)
    this.stack = new CommandStack(this.state)
    this.notify()
  }

  private notify(): void {
    this.version += 1
    this.listeners.forEach((listener) => listener())
  }
}
