// Unencrypted data from earlier versions (T39.1, framework-free, ADR-004): found once, then moved into the vault entry by entry
// (each one read, sealed, read back, and only then deleted), or deleted when the person asks. Never deleted silently.
import { loadDraft, saveDraft } from '../persistence/drafts'
import { readItem, writeItem } from './items'
import {
  deleteAllLeftovers, deleteLegacyDraft, deleteLegacySignature, deleteLegacyStamps, dropEmptyLegacyDrafts, findLeftovers, isEmpty,
  readLegacyDraft, readLegacySignature, readLegacyStamps, type Leftover, type LegacyPorts,
} from './legacy'
import type { VaultHandle } from './vaultDb'

export type { Leftover } from './legacy'

/** What the notice about old data says. `failed` names entries that stayed unencrypted in the last move, as they were. */
export type Leftovers =
  | { kind: 'checking' }
  | { kind: 'none' }
  | { kind: 'present'; leftover: Leftover; failed: string[] }
  | { kind: 'moving'; leftover: Leftover }
  | { kind: 'deleting'; leftover: Leftover }
  /** The browser refused to read: nothing is known, nothing is touched. */
  | { kind: 'unknown' }

const sameBytes = (a: ArrayBuffer, b: ArrayBuffer) => {
  if (a.byteLength !== b.byteLength) return false
  const x = new Uint8Array(a), y = new Uint8Array(b)
  return x.every((byte, index) => byte === y[index])
}

export class LeftoverSession {
  state: Leftovers = { kind: 'checking' }
  private readonly ports: LegacyPorts
  private listeners = new Set<() => void>()
  private version = 0

  constructor(ports: LegacyPorts) {
    this.ports = ports
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion = (): number => this.version

  private set(state: Leftovers) {
    this.state = state
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  async check(failed: string[] = []): Promise<void> {
    try {
      const leftover = await findLeftovers(this.ports)
      this.set(isEmpty(leftover) ? { kind: 'none' } : { kind: 'present', leftover, failed })
    } catch (problem) {
      console.warn('Old data could not be read', problem)
      this.set({ kind: 'unknown' })
    }
  }

  /** Moves everything into the open vault. An entry that cannot be moved stays as it was and is named; nothing is half done. */
  async encrypt(vault: VaultHandle): Promise<void> {
    if (this.state.kind !== 'present') return
    const { leftover } = this.state
    this.set({ kind: 'moving', leftover })
    const failed: string[] = []
    for (const { id, name } of leftover.drafts) {
      try {
        const record = await readLegacyDraft(this.ports, id)
        if (!record) continue
        await saveDraft(vault, record)
        const back = await loadDraft(vault, id)
        if (!back || back.name !== record.name || !sameBytes(back.pdfBytes, record.pdfBytes) || back.overlays.length !== record.overlays.length) throw new Error('read back differs')
        await deleteLegacyDraft(this.ports, id)
      } catch (problem) {
        console.warn('Draft not moved into the vault', problem)
        failed.push(name)
      }
    }
    try {
      await dropEmptyLegacyDrafts(this.ports)
    } catch { /* stays until the next move */ }
    if (leftover.signature) {
      try {
        const text = await readLegacySignature(this.ports)
        if (text !== null) {
          // A signature remembered in the vault is newer than the old one: it is never replaced. The old one then stays
          // unencrypted and named, until „Löschen …“ removes it after asking; the same one means an earlier move was done.
          const stored = await readItem(vault, 'signature')
          if (stored !== null && stored !== text) throw new Error('another signature is in the vault')
          if (stored === null) await writeItem(vault, 'signature', text)
          if (await readItem(vault, 'signature') !== text) throw new Error('read back differs')
        }
        await deleteLegacySignature(this.ports)
      } catch (problem) {
        console.warn('Signature not moved into the vault', problem)
        failed.push('signature')
      }
    }
    if (leftover.stamps) {
      try {
        const stored = await readItem(vault, 'stamps')
        const kept: unknown[] = stored ? JSON.parse(stored) as unknown[] : []
        // A move that stopped after writing must not double the stamps when it runs again.
        const merged = [...new Set([...kept, ...readLegacyStamps(this.ports)].map(stamp => JSON.stringify(stamp)))]
        const text = `[${merged.join(',')}]`
        await writeItem(vault, 'stamps', text)
        if (await readItem(vault, 'stamps') !== text) throw new Error('read back differs')
        deleteLegacyStamps(this.ports)
      } catch (problem) {
        console.warn('Stamps not moved into the vault', problem)
        failed.push('stamps')
      }
    }
    await this.check(failed)
  }

  /** „Unverschlüsselt Gespeichertes löschen“: cannot be undone; the caller has asked first. */
  async deleteAll(): Promise<boolean> {
    if (this.state.kind !== 'present') return false
    const { leftover } = this.state
    this.set({ kind: 'deleting', leftover })
    try {
      await deleteAllLeftovers(this.ports)
      await this.check()
      return true
    } catch (problem) {
      console.warn('Old data not deleted', problem)
      await this.check()
      return false
    }
  }
}
