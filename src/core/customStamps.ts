// Own stamps (T39.1, framework-free, ADR-004): sealed in the vault while it is open; without it they last until the tab closes.
import { parseCustomStamps, serializeCustomStamps, type StampDesign } from './stamps'
import { readItem, writeItem } from './vault/items'
import type { VaultHandle } from './vault/vaultDb'

/** How storing own stamps went: kept in the vault, kept only for this visit (no open vault), or refused. */
export type StampKeep = 'kept' | 'visit' | 'failed'

/** visit: no open vault, the list lasts for this visit. reading: the vault's list is being read. ready: the vault's list.
 *  failed: it could not be read; it stays sealed as it is, and nothing is written over it. */
export type StampsPhase = 'visit' | 'reading' | 'ready' | 'failed'

export class CustomStamps {
  stamps: StampDesign[] = []
  phase: StampsPhase = 'visit'
  private handle: VaultHandle | null = null
  private reading = 0
  private readonly listeners = new Set<() => void>()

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
      const text = await readItem(handle, 'stamps')
      if (attempt === this.reading) this.set('ready', parseCustomStamps(text))
    } catch {
      if (attempt === this.reading) this.set('failed', [])
    }
  }

  /** Stores the list: sealed when the vault's list was read, for the visit without a vault; refused while reading or
   *  after a failed read, so the sealed list is never replaced by one made without it. */
  store = async (next: StampDesign[]): Promise<StampKeep> => {
    const handle = this.handle
    if (!handle) { this.set('visit', next); return 'visit' }
    if (this.phase !== 'ready') return 'failed'
    try {
      await writeItem(handle, 'stamps', serializeCustomStamps(next))
      // Locked or switched meanwhile: it is kept, but the list shown now is another vault's (or none).
      if (handle === this.handle) { this.reading++; this.set('ready', next) }
      return 'kept'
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
