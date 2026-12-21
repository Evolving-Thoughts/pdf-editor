// Ein PDF, ein schreibender Tab: a draft is written by the one tab that holds it (a Web Lock named after the draft), so two
// tabs never make two versions of one PDF. Different PDFs in different tabs are written side by side. Another tab asks the
// holder to save and close it („Hier übernehmen“); only a holder that does not answer loses it without being asked.
// Without Web Locks every tab writes, as before: the stored-state check of the saver still keeps both versions then.

/** The part of `navigator.locks` used here. */
export interface LockManagerPort {
  request(name: string, options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void> | void): Promise<unknown>
}

/** Between the tabs of this browser: which draft is asked for, never its content. */
export type ClaimMessage =
  | { kind: 'leave'; id: string; ask: string }
  /** The holder could not save it, or is using it for an action under way: it stays there. */
  | { kind: 'kept'; id: string; ask: string }
  /** The asker stopped waiting: an answer that comes later keeps the draft where it is. */
  | { kind: 'stay'; id: string; ask: string }
  /** A tab took it over: others still waiting for it hear that it moved, instead of „no answer“. */
  | { kind: 'taken'; id: string; ask: string }

export interface ClaimChannel {
  post(message: ClaimMessage): void
  listen(listener: (message: ClaimMessage) => void): () => void
}

export interface ClaimHandlers {
  /** Another tab asks for this draft: save it and close it here. False: it could not be saved, so it stays here.
   *  `givenUp`: the other tab stopped waiting meanwhile; then it is saved but not closed. */
  leave(id: string, givenUp: () => boolean): Promise<boolean>
  /** Taken without an answer from here (the other tab waited in vain): save what is here, then close it. */
  lost(id: string): void
}

/** `elsewhere`: another tab of this browser has it open. */
export type ClaimAnswer = 'held' | 'elsewhere'
/** `kept`: the other tab could not save it and keeps it; `noAnswer`: it did not answer in time; `taken`: a third tab took it
 *  over first, ask again to have it from there. */
export type TakeOverAnswer = 'held' | 'kept' | 'noAnswer' | 'taken'

/** One draft as this tab holds it: asking for the lock, or holding it until `letGo`. */
type Hold =
  | { kind: 'asking'; answer: Promise<ClaimAnswer> }
  | { kind: 'held'; letGo: () => void }

const lockName = (id: string) => `pdf-editor-draft:${id}`
const isAbort = (problem: unknown) => problem instanceof Error && problem.name === 'AbortError'

export class DraftClaims {
  private holds = new Map<string, Hold>()
  /** The draft the shown document is: held for as long as it is shown. */
  private followed: string | null = null
  /** Drafts claimed for an action under way (opening, deleting): held until `unpin`. */
  private pinned = new Set<string>()
  private stopListening: () => void
  private ended = false
  private readonly locks: LockManagerPort | undefined
  private readonly channel: ClaimChannel
  private readonly handlers: ClaimHandlers

  constructor(locks: LockManagerPort | undefined, channel: ClaimChannel, handlers: ClaimHandlers) {
    this.locks = locks
    this.channel = channel
    this.handlers = handlers
    this.stopListening = channel.listen(message => void this.heard(message))
  }

  /** Whether this tab holds the draft (or every tab writes, without Web Locks). */
  isHeld(id: string): boolean { return !this.locks || this.holds.get(id)?.kind === 'held' }

  /** The shown document is this draft now (null: none). The draft shown before is let go unless an action holds it. */
  follow(id: string | null) {
    if (this.followed === id) return
    const before = this.followed
    this.followed = id
    if (before) this.letGoUnlessNeeded(before)
    // Opened here (a new file, or a draft claimed first): nobody else has it, so this is no question. Should another tab
    // hold it after all, this tab waits in line for it instead of going on as if it held it.
    if (id && !this.holds.has(id)) void this.claim(id, false).then(answer => {
      if (answer === 'elsewhere' && this.followed === id && !this.holds.has(id) && !this.ended) void this.request(id, {})
    })
  }

  /** Takes the draft if no other tab has it, and holds it until `unpin` (or while it is followed). */
  claim(id: string, pin = true): Promise<ClaimAnswer> {
    if (pin) this.pinned.add(id)
    if (!this.locks) return Promise.resolve('held')
    const hold = this.holds.get(id)
    if (hold?.kind === 'held') return Promise.resolve('held')
    if (hold?.kind === 'asking') return hold.answer
    const answer = this.request(id, { ifAvailable: true })
    return answer
  }

  /** The action that claimed it is over. */
  unpin(id: string) {
    this.pinned.delete(id)
    this.letGoUnlessNeeded(id)
  }

  /** Asks the tab that has it to save and close it, and waits for the lock up to `waitMs`. Held afterwards as by `claim`. */
  async takeOver(id: string, waitMs: number): Promise<TakeOverAnswer> {
    this.pinned.add(id)
    if (!this.locks || this.holds.get(id)?.kind === 'held') return 'held'
    const ask = crypto.randomUUID()
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), waitMs)
    let heard: 'kept' | 'taken' | null = null
    const unlisten = this.channel.listen(message => {
      if (message.kind === 'kept' && message.ask === ask) { heard = 'kept'; stop.abort() }
      if (message.kind === 'taken' && message.id === id && message.ask !== ask) { heard = 'taken'; stop.abort() }
    })
    try {
      const waiting = this.request(id, { signal: stop.signal })
      this.channel.post({ kind: 'leave', id, ask })
      const answer = await waiting
      if (answer === 'held') {
        this.channel.post({ kind: 'taken', id, ask })
        return 'held'
      }
      if (!heard) this.channel.post({ kind: 'stay', id, ask })
      return heard ?? 'noAnswer'
    } finally {
      clearTimeout(timer)
      unlisten()
    }
  }

  /** Takes it from a tab that did not answer: that tab saves what it has as far as it still can, and closes it. */
  async force(id: string): Promise<void> {
    this.pinned.add(id)
    if (!this.locks || this.holds.get(id)?.kind === 'held') return
    await this.request(id, { steal: true })
  }

  dispose() {
    this.ended = true
    this.stopListening()
    for (const id of [...this.holds.keys()]) this.letGo(id)
  }

  private letGoUnlessNeeded(id: string) {
    if (id !== this.followed && !this.pinned.has(id)) this.letGo(id)
  }

  private letGo(id: string) {
    const hold = this.holds.get(id)
    this.holds.delete(id)
    if (hold?.kind === 'held') hold.letGo()
  }

  /** Asks the browser for the lock. Answers `elsewhere` when it is not available (`ifAvailable`) or the wait was aborted. */
  private request(id: string, options: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }): Promise<ClaimAnswer> {
    let answered: (answer: ClaimAnswer) => void = () => {}
    const answer = new Promise<ClaimAnswer>(resolve => { answered = resolve })
    const hold: Hold = { kind: 'asking', answer }
    this.holds.set(id, hold)
    const mine = () => this.holds.get(id) === hold
    let granted: Hold | null = null
    this.locks!.request(lockName(id), options, lock => {
      if (!lock) return
      // Asked for and no longer wanted (let go, or the tab ended) while the browser decided: give it back at once.
      if (!mine() || this.ended) return
      return new Promise<void>(letGo => {
        granted = { kind: 'held', letGo }
        this.holds.set(id, granted)
        answered('held')
      })
    }).then(() => {
      if (mine()) this.holds.delete(id)
      answered('elsewhere')
    }, problem => {
      // Taken by another tab while held (`steal`): this tab may no longer write it.
      if (granted && this.holds.get(id) === granted) {
        this.holds.delete(id)
        this.pinned.delete(id)
        this.handlers.lost(id)
      } else if (mine()) this.holds.delete(id)
      if (!isAbort(problem)) console.warn(problem)
      answered('elsewhere')
    })
    return answer
  }

  /** Asks whose asker stopped waiting before the answer. */
  private given = new Set<string>()
  /** Drafts being handed over right now: a second ask meanwhile is not answered twice; it hears who took it. */
  private leaving = new Set<string>()

  private async heard(message: ClaimMessage) {
    if (message.kind === 'stay') { this.given.add(message.ask); return }
    if (message.kind !== 'leave' || this.holds.get(message.id)?.kind !== 'held') return
    // Held for an action under way here (opening it, deleting it): not given away in the middle of it.
    if (this.pinned.has(message.id) && this.followed !== message.id) {
      this.channel.post({ kind: 'kept', id: message.id, ask: message.ask })
      return
    }
    if (this.leaving.has(message.id)) return
    this.leaving.add(message.id)
    let left = false
    try { left = await this.handlers.leave(message.id, () => this.given.has(message.ask)) } catch (problem) { console.warn(problem) }
    finally { this.leaving.delete(message.id) }
    const late = this.given.delete(message.ask)
    if (late) return
    if (left) {
      this.pinned.delete(message.id)
      if (this.followed === message.id) this.followed = null
      this.letGo(message.id)
    } else this.channel.post({ kind: 'kept', id: message.id, ask: message.ask })
  }
}

/** The browser's locks and a BroadcastChannel; without them, a tab that writes like every other. */
export function browserClaimPorts(): { locks: LockManagerPort | undefined; channel: ClaimChannel } {
  const locks = typeof navigator !== 'undefined' && navigator.locks ? navigator.locks as unknown as LockManagerPort : undefined
  if (typeof BroadcastChannel === 'undefined') return { locks, channel: { post: () => {}, listen: () => () => {} } }
  const channel = new BroadcastChannel('pdf-editor-draft-claims')
  return {
    locks,
    channel: {
      post: message => channel.postMessage(message),
      listen: listener => {
        const onMessage = (event: MessageEvent<ClaimMessage>) => listener(event.data)
        channel.addEventListener('message', onMessage)
        return () => channel.removeEventListener('message', onMessage)
      },
    },
  }
}
