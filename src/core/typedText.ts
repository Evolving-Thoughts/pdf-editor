// Text being typed into a textbox or comment that is not in the document yet (framework-free, ADR-004).
// The text reaches the store as one command when typing ends; until then the foil panel reads it from here,
// so it names the entry with what stands on the page. No history: it is only what is on screen. Each view hands
// over how to commit its text, so saving (T34.2) can take it into the document without waiting for the field to lose focus,
// and which part of its object the text is, so the automatic save can store it as typed without touching the field.
import type { EditorState } from './model'

/** The part of an object the typed text belongs to: a textbox's text or a comment's note. */
export type TypedField = 'text' | 'note'

export class TypedText {
  private texts = new Map<string, string>()
  private commits = new Map<string, () => void>()
  private fields = new Map<string, TypedField>()
  private listeners = new Set<() => void>()
  private version = 0

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = (): number => this.version

  /** Overlay id → typed text; a new map after every change. */
  get current(): ReadonlyMap<string, string> {
    return this.texts
  }

  /** `commit` writes the text into the document as one command, the way ending the typing would. */
  set(id: string, text: string, commit?: () => void, field?: TypedField): void {
    if (commit) this.commits.set(id, commit)
    if (field) this.fields.set(id, field)
    if (this.texts.get(id) === text) return
    this.texts = new Map(this.texts).set(id, text)
    this.changed()
  }

  clear(id: string): void {
    this.commits.delete(id)
    this.fields.delete(id)
    if (!this.texts.has(id)) return
    this.texts = new Map(this.texts)
    this.texts.delete(id)
    this.changed()
  }

  /** Everything typed goes into the document now; typing may go on in the same field. */
  commitAll(): void {
    for (const id of [...this.texts.keys()]) {
      const commit = this.commits.get(id)
      commit?.()
      this.clear(id)
    }
  }

  /** The state as it would be with everything typed taken in, for saving: no command, no history, the fields stay as they
   *  are. The same object when nothing is typed. */
  apply(state: EditorState): EditorState {
    if (!this.texts.size) return state
    const overlays = state.overlays.map(overlay => {
      const text = this.texts.get(overlay.id), field = this.fields.get(overlay.id) ?? 'text'
      if (text === undefined || !(field in overlay)) return overlay
      return { ...overlay, [field]: text }
    })
    return { ...state, overlays }
  }

  private changed() {
    this.version += 1
    this.listeners.forEach(listener => listener())
  }
}
