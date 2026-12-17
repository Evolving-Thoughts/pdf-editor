// Neue Version der App (T39.2, framework-free, ADR-001): a new service worker is installed in the background and takes
// over only when no document is open, or when the person agrees after their unsaved work has been asked about.

/** current: nothing waits. ready: a new version is installed and waits, because a document is open. applying: it takes
 *  over; the page reloads once it controls it. `consented`: after „Neu laden“; without it, it took over because no document
 *  was open, and a document opened before the takeover sends it back to ready (Review Codex 10). */
export type AppUpdate = { kind: 'current' } | { kind: 'ready' } | { kind: 'applying'; consented: boolean }

export interface AppUpdatePorts {
  /** The same question as before another document opens: unsaved work is asked about. */
  mayLeave(): Promise<boolean>
}

export class AppUpdateSession {
  state: AppUpdate = { kind: 'current' }
  private readonly listeners = new Set<() => void>()
  private readonly ports: AppUpdatePorts
  private open = false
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

  /** A new version is installed and waits; `activate` lets it take over. */
  found(activate: () => void): void {
    if (this.state.kind === 'applying') return
    this.activate = activate
    if (this.open) this.set({ kind: 'ready' })
    else this.take(false)
  }

  /** Whether a document is shown (or being opened). Once it is closed, a waiting version takes over: nothing is lost. */
  documentShown(open: boolean): void {
    this.open = open
    if (!open && this.state.kind === 'ready') this.take(false)
    // Opened before the new version took over: it waits for consent, the takeover then reloads nothing by itself.
    else if (open && this.state.kind === 'applying' && !this.state.consented) this.set({ kind: 'ready' })
  }

  /** „Neu laden“: the person agrees; unsaved work is asked about first. Resolves whether the new version takes over. */
  async apply(): Promise<boolean> {
    if (this.state.kind !== 'ready') return this.state.kind === 'applying'
    if (this.open && !await this.ports.mayLeave()) return false
    // Asking took a moment: another „Neu laden“ or the closed document may have let it take over meanwhile.
    const now = this.getState()
    if (now.kind !== 'ready') return now.kind === 'applying'
    this.take(true)
    return true
  }

  /** Only a takeover this tab asked for reloads it; one started by another tab waits for this one's consent. */
  get reloadOnTakeover(): boolean {
    return this.state.kind === 'applying' && (this.state.consented || !this.open)
  }

  private take(consented: boolean) {
    this.set({ kind: 'applying', consented })
    this.activate?.()
  }

  private set(state: AppUpdate) {
    this.state = state
    for (const listener of this.listeners) listener()
  }
}
