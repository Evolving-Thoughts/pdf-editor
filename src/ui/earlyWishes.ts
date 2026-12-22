import type { HelpTopic } from '../core/help'

/** What someone asks of the start page while the editor behind it is still loading. */
export type EarlyWish = { kind: 'pdf'; file: File } | { kind: 'refused' } | { kind: 'scan' } | { kind: 'help'; topic: HelpTopic | null }

/** Holds the last wish until the editor is there and hands it over once. A file picker opened before that may answer after it:
 *  such a wish goes straight through. */
export class EarlyWishes {
  private waiting: EarlyWish | null = null
  private editor: ((wish: EarlyWish) => void) | null = null
  private readonly listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  readonly current = () => this.waiting

  ask(wish: EarlyWish) {
    if (this.editor) this.editor(wish)
    else this.set(wish)
  }
  drop() { this.set(null) }
  /** The editor takes over; the wish that waits is its first. */
  follow(editor: (wish: EarlyWish) => void): () => void {
    this.editor = editor
    const wish = this.waiting
    this.set(null)
    if (wish) editor(wish)
    return () => { if (this.editor === editor) this.editor = null }
  }
  private set(wish: EarlyWish | null) {
    if (wish === this.waiting) return
    this.waiting = wish
    for (const listener of this.listeners) listener()
  }
}
export const earlyWishes = new EarlyWishes()
