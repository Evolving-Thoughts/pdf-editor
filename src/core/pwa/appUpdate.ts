// Neue Version der App (T39.2, framework-free, ADR-001): a new service worker is installed in the background and takes
// over only when no document is open, or when the person agrees after their unsaved work has been asked about.

/** current: nothing waits. ready: a new version is installed and waits, because a document is open. applying: it takes
 *  over; the page reloads once it controls it. `consent`: the document and edit state „Neu laden“ was agreed for (null: it
 *  took over because no document was open). A document opened, switched or edited before the takeover is asked about again
 *  (Review Codex 10, r2 7). */
export type AppUpdate = { kind: 'current' } | { kind: 'ready' } | { kind: 'applying'; consent: string | null }

export interface AppUpdatePorts {
  /** The same question as before another document opens: unsaved work is asked about. */
  mayLeave(): Promise<boolean>
  /** Which document is shown and how far it was edited, unsaved work included (`workStand`); changes with every switch,
   *  every edit and every typed letter. */
  stand(): string
  /** Takes text still being typed into the document, and a fitting „Text ändern“ paragraph, so the question and the save
   *  cover it and the leaving itself changes nothing afterwards (Gemini 5). */
  settle?(): void | Promise<void>
  /** Asking about unsaved work failed (a holder threw): said to the person; the new version keeps waiting (Gemini review 10). */
  failed?(problem: unknown): void
  /** Leaving was agreed to, but no reload follows (edited meanwhile, the new version went away): the document stays, and work
   *  agreed to be let go counts again (Codex 4). */
  stay?(): void
}

export class AppUpdateSession {
  state: AppUpdate = { kind: 'current' }
  private readonly listeners = new Set<() => void>()
  private readonly ports: AppUpdatePorts
  private open = false
  private asking: Promise<boolean> | null = null
  /** Lets the waiting version take over. */
  private activate: (() => void) | null = null
  constructor(ports: AppUpdatePorts) {
    this.ports = ports
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getState = (): AppUpdate => this.state

  /** A new version is installed and waits; `activate` lets it take over. Found again while it was taking over (the waiting
   *  worker became redundant and a newer one waits now): the newer one is asked to take over, with the same consent. */
  found(activate: () => void): void {
    if (this.state.kind === 'applying' && this.covered()) {
      if (activate !== this.activate) { this.activate = activate; activate() }
      return
    }
    this.notReloading()
    this.activate = activate
    if (this.open) this.set({ kind: 'ready' })
    else this.take(null)
  }

  /** Whether a document is shown (or being opened). Once it is closed, a waiting version takes over: nothing is lost. */
  documentShown(open: boolean): void {
    this.open = open
    if (!open && this.state.kind === 'ready') this.take(null)
    // Opened before the new version took over: it waits for consent, the takeover then reloads nothing by itself.
    else if (open && this.state.kind === 'applying' && this.state.consent === null) this.set({ kind: 'ready' })
  }

  /** „Neu laden“: the person agrees; unsaved work is asked about first. Resolves whether the new version takes over. */
  apply(): Promise<boolean> {
    // Pressed again while asking: the same answer.
    this.asking ??= this.ask().finally(() => { this.asking = null })
    return this.asking
  }

  private async ask(): Promise<boolean> {
    if (this.state.kind !== 'ready') return this.state.kind === 'applying'
    if (!this.open) return this.takeNow()
    // Every way out but the takeover keeps the document: what its holders agreed to let go counts again (Codex r5 2).
    let taken = false
    try {
      await this.ports.settle?.()
      const asked = this.ports.stand()
      let left: boolean
      try {
        left = await this.ports.mayLeave()
      } catch (problem) {
        this.ports.failed?.(problem)
        return false
      }
      // Edited while asking or saving (Review Codex r3 2): what was saved is not what is shown; it waits for „Neu laden“.
      if (!left || this.ports.stand() !== asked) return false
      taken = this.takeNow()
      return taken
    } finally {
      if (!taken && this.open) this.ports.stay?.()
    }
  }

  /** Takes over for the stand shown now, unless asking took a moment and another „Neu laden“, the closed document or a
   *  version gone meanwhile decided it. */
  private takeNow(): boolean {
    const now = this.getState()
    if (now.kind !== 'ready') return now.kind === 'applying'
    this.take(this.ports.stand())
    return true
  }

  /** The waiting version is gone without a newer one (redundant: an install that failed or was replaced): nothing waits any
   *  more, so „Neu laden“ goes and nothing hangs in „applying“ (Claude 8, Gemini 8). */
  lost(): void {
    this.notReloading()
    this.activate = null
    if (this.state.kind !== 'current') this.set({ kind: 'current' })
  }

  /** Only a takeover this tab asked for reloads it; one started by another tab waits for this one's consent. */
  get reloadOnTakeover(): boolean {
    return this.state.kind === 'applying' && this.covered()
  }

  /** Whether reloading now loses nothing that was not agreed to: no document open, or the one and the edits agreed for. */
  private covered(): boolean {
    if (this.state.kind !== 'applying') return false
    return this.state.consent === null ? !this.open : this.state.consent === this.ports.stand()
  }

  /** A reload agreed to will not come: the document stays. */
  private notReloading() {
    if (this.state.kind === 'applying' && this.state.consent !== null) this.ports.stay?.()
  }

  private take(consent: string | null) {
    this.set({ kind: 'applying', consent })
    this.activate?.()
  }

  private set(state: AppUpdate) {
    this.state = state
    for (const listener of this.listeners) listener()
  }
}

/**
 * The stand consent to „Neu laden“ covers (Review Codex r2 7, r3 3): the shown document, its edits, text typed but not yet
 * taken into it, the „Text ändern“ session, and which work outside the document is open (Codex r4 4: a scan or the details
 * begun after consenting). Any of them changing means work the consent did not see.
 */
export function workStand(parts: {
  generation: number
  store: { getVersion(): number; typed: { getVersion(): number } }
  sourceText: { getWorkVersion(): number }
  work?: OpenWork
}): string {
  const open = parts.work ? (Object.keys(parts.work) as (keyof OpenWork)[]).filter(part => part !== 'document' && parts.work![part]).sort().join(',') : ''
  return [parts.generation, parts.store.getVersion(), parts.store.typed.getVersion(), parts.sourceText.getWorkVersion(), open].join(':')
}

/** What a reload would lose besides the shown document (Gemini review 6): a scan, a file being opened, the password or
 *  details dialog, the vault dialog, an open question, old data being moved or deleted. Each part is named, so a new flow
 *  has to say whether it counts. */
export interface OpenWork {
  document: boolean
  scanning: boolean
  opening: boolean
  password: boolean
  details: boolean
  vault: boolean
  question: boolean
  leftovers: boolean
}
export const NO_OPEN_WORK: OpenWork = { document: false, scanning: false, opening: false, password: false, details: false, vault: false, question: false, leftovers: false }
/** Whether anything is open that a takeover without consent would lose. */
export const workOpen = (work: OpenWork) => Object.values(work).some(Boolean)
