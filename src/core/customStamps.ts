// Own stamps (T39.1, framework-free, ADR-004): sealed in the vault while it is open; without it they last until the tab closes.
import { MAX_CUSTOM_STAMPS, parseCustomStamps, serializeCustomStamps, type StampDesign } from './stamps'
import { ItemChangedError, readItemForChange, replaceItem } from './vault/items'
import type { Sealed } from './vault/sealing'
import type { VaultHandle } from './vault/vaultDb'
import { lostConnection } from './vault/vault'

/** How storing own stamps went: kept in the vault, kept only for this visit (no open vault), refused, or not stored because
 *  the list would hold more than `MAX_CUSTOM_STAMPS` (the list shown is then the stored one). */
export type StampKeep = 'kept' | 'visit' | 'failed' | 'full'

/** visit: no open vault, the list lasts for this visit. reading: the vault's list is being read. ready: the vault's list.
 *  failed: it could not be read; it stays sealed as it is, and nothing is written over it. */
export type StampsPhase = 'visit' | 'reading' | 'ready' | 'failed'

export class CustomStamps {
  stamps: StampDesign[] = []
  phase: StampsPhase = 'visit'
  private handle: VaultHandle | null = null
  /** The vault's list as read (`stamps` when `ready`) and what lay stored for it: a save writes only over that one. */
  private base: { stamps: StampDesign[]; sealed: Sealed | null } | null = null
  private reading = 0
  private readonly listeners = new Set<() => void>()
  /** Opens the connection to the open vault again (`VaultSession.ready(true)`). */
  private readonly reconnect: ((fresh: boolean) => Promise<VaultHandle>) | null

  constructor(reconnect?: (fresh: boolean) => Promise<VaultHandle>) {
    this.reconnect = reconnect ?? null
  }

  /** Work on the vault: once more with a connection opened again if the browser closed it (a phone, Gemini 6); the same vault
   *  only. A failed transaction wrote nothing. */
  private async connected<T>(handle: VaultHandle, work: (handle: VaultHandle) => Promise<T>): Promise<T> {
    try {
      return await work(handle)
    } catch (problem) {
      if (!lostConnection(problem) || !this.reconnect) throw problem
      const again = await this.reconnect(true)
      if (again.id !== handle.id) throw problem
      return work(again)
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getStamps = (): StampDesign[] => this.stamps

  /** The vault opened, closed or got moved entries: read the list again. Closing hides the vault's stamps. */
  async refresh(handle: VaultHandle | null): Promise<void> {
    this.handle = handle
    const attempt = ++this.reading
    if (!handle) {
      if (this.phase !== 'visit') this.set('visit', [])
      return
    }
    this.set('reading', this.phase === 'ready' ? this.stamps : [])
    try {
      const { text, sealed } = await this.connected(handle, open => readItemForChange(open, 'stamps'))
      if (attempt !== this.reading) return
      const stamps = parseCustomStamps(text)
      this.base = { stamps, sealed }
      this.set('ready', stamps)
    } catch {
      if (attempt === this.reading) this.set('failed', [])
    }
  }

  /** Stores the list: sealed when the vault's list was read, for the visit without a vault; refused while reading or
   *  after a failed read, so the sealed list is never replaced by one made without it. */
  store = async (next: StampDesign[]): Promise<StampKeep> => {
    const handle = this.handle
    if (next.length > MAX_CUSTOM_STAMPS) return 'full'
    if (!handle) { this.set('visit', next); return 'visit' }
    if (this.phase !== 'ready' || !this.base) return 'failed'
    const base = this.base
    try {
      // Changed in another tab since it was read (Review Codex r2 3): this change is laid onto that list instead.
      let list = next, previous = base.sealed
      for (let round = 0; ; round++) {
        try {
          const sealed = await this.connected(handle, open => replaceItem(open, 'stamps', serializeCustomStamps(list), previous))
          // Locked or switched meanwhile: it is kept, but the list shown now is another vault's (or none).
          if (handle.id === this.handle?.id) { this.reading++; this.base = { stamps: list, sealed }; this.set('ready', list) }
          return 'kept'
        } catch (problem) {
          if (!(problem instanceof ItemChangedError) || round >= 2) throw problem
          const theirs = await this.connected(handle, open => readItemForChange(open, 'stamps')), stored = parseCustomStamps(theirs.text)
          list = mergeStamps(base.stamps, next, stored)
          previous = theirs.sealed
          // Both changes together do not fit (Review Codex r3 1): nothing is written, the stored list is shown.
          if (list.length > MAX_CUSTOM_STAMPS) {
            if (handle.id === this.handle?.id) { this.reading++; this.base = { stamps: stored, sealed: theirs.sealed }; this.set('ready', stored) }
            return 'full'
          }
        }
      }
    } catch {
      return 'failed'
    }
  }

  private set(phase: StampsPhase, stamps: StampDesign[]) {
    this.phase = phase
    this.stamps = stamps
    for (const listener of this.listeners) listener()
  }
}

/** `next` made from `base`, laid onto `theirs`: what this change added comes first, what it removed goes, the rest is theirs. */
function mergeStamps(base: readonly StampDesign[], next: readonly StampDesign[], theirs: readonly StampDesign[]): StampDesign[] {
  const key = (stamp: StampDesign) => JSON.stringify(stamp)
  const before = new Set(base.map(key)), after = new Set(next.map(key))
  const added = next.filter(stamp => !before.has(key(stamp))), removed = new Set(base.map(key).filter(item => !after.has(item)))
  const addedKeys = new Set(added.map(key))
  return [...added, ...theirs.filter(stamp => !removed.has(key(stamp)) && !addedKeys.has(key(stamp)))]
}
