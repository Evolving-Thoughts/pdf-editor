import type { HelpTopic } from '../core/help'

/** What someone asks of the start page while the editor behind it is still loading. */
export type EarlyWish = { kind: 'pdf'; file: File } | { kind: 'refused' } | { kind: 'scan' } | { kind: 'help'; topic: HelpTopic | null }

/** Holds what was wished for until the editor is there and hands it over once: the last document asked for (a PDF, a scan) and
 *  beside it the last question, so help does not push a chosen PDF away. A file picker opened before that may answer after it:
 *  such a wish goes straight through. */
export class EarlyWishes {
  private work: EarlyWish | null = null
  private aside: EarlyWish | null = null
  private editor: ((wish: EarlyWish) => void) | null = null
  private readonly listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  readonly current = () => this.work ?? this.aside

  ask(wish: EarlyWish) {
    if (this.editor) this.editor(wish)
    else if (wish.kind === 'pdf' || wish.kind === 'scan') this.set(wish, null)
    else this.set(this.work, wish)
  }
  drop() { this.set(null, null) }
  /** The editor takes over; the wishes that wait are its first. */
  follow(editor: (wish: EarlyWish) => void): () => void {
    this.editor = editor
    const waiting = [this.work, this.aside]
    this.set(null, null)
    for (const wish of waiting) if (wish) editor(wish)
    return () => { if (this.editor === editor) this.editor = null }
  }
  private set(work: EarlyWish | null, aside: EarlyWish | null) {
    if (work === this.work && aside === this.aside) return
    this.work = work
    this.aside = aside
    for (const listener of this.listeners) listener()
  }
}
export const earlyWishes = new EarlyWishes()
