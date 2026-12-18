// Unencrypted data from earlier versions (T39.1, framework-free, ADR-004): found once, then moved into the vault entry by entry
// (each one read, sealed, read back, and only then deleted), or deleted when the person asks. Never deleted silently.
import { createId } from '../model'
import { MAX_CUSTOM_STAMPS } from '../stamps'
import { listDrafts, loadDraft, saveDraft, usedSources, type DraftRecord } from '../persistence/drafts'
import { ItemChangedError, readItem, readItemForChange, replaceItem } from './items'
import {
  canonical, deleteAllLeftovers, deleteLegacyDraft, deleteLegacySignature, deleteLegacyStamps, findLeftovers,
  isEmpty, readLegacyDraft, readLegacySignature, readLegacyStamps, type Leftover, type LegacyPorts,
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

/** Whether the vault holds this draft whole as it is: everything a reopened draft shows, bytes included. */
function sameDraft(a: DraftRecord, b: DraftRecord): boolean {
  const shown = ({ name, createdAt, updatedAt, overlays, formValues, redactionApplied, redactions, pages, metadata }: DraftRecord) =>
    canonical({ name, createdAt, updatedAt, overlays, formValues, redactionApplied, redactions, pages, metadata })
  const sourcesA = usedSources(a), sourcesB = usedSources(b)
  return shown(a) === shown(b) && sameBytes(a.pdfBytes, b.pdfBytes) && sourcesA.length === sourcesB.length &&
    sourcesA.every((source, index) => source.id === sourcesB[index].id && sameBytes(source.bytes, sourcesB[index].bytes))
}

/** Saves a draft under an id the vault does not hold yet and reads it back whole. */
async function saveAsNew(vault: VaultHandle, record: DraftRecord) {
  await saveDraft(vault, record, { onlyNew: true })
  const back = await loadDraft(vault, record.id)
  if (!back || !sameDraft(back, record)) throw new Error('read back differs')
}

/**
 * Keeps the old version beside a different vault draft, unless an earlier move kept it already: a move stopped again and
 * again after saving the copy makes it only once (Review Codex r2 9). The copy is found by its content, never by an id
 * made from it, so nothing readable in the vault depends on the content.
 */
async function keepBeside(vault: VaultHandle, record: DraftRecord) {
  const alike = (await listDrafts(vault)).filter(draft => draft.id !== record.id && draft.name === record.name && draft.createdAt === record.createdAt && draft.updatedAt === record.updatedAt)
  for (const { id } of alike) {
    try {
      const there = await loadDraft(vault, id)
      if (there && sameDraft(there, record)) return
    } catch { /* a damaged entry is no copy of it */ }
  }
  await saveAsNew(vault, { ...record, id: createId() })
}

/** Another tab changed what this move read; what it changed stays, for the next move. */
const changedMeanwhile = () => new Error('changed meanwhile')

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
    // One move at a time across tabs (Review Codex r3 5): a second waits and then finds the first one's work done.
    const failed = await (this.ports.exclusive ?? (work => work()))(() => this.move(vault, leftover))
    await this.check(failed)
  }

  private async move(vault: VaultHandle, leftover: Leftover): Promise<string[]> {
    const failed: string[] = []
    for (const { id, name } of leftover.drafts) {
      try {
        const legacy = await readLegacyDraft(this.ports, id)
        if (!legacy) continue
        const { record, stamp } = legacy
        // Never over a draft the vault holds already: an earlier move may have stopped before the plaintext went, and the
        // draft may have been edited since. The same one: only the plaintext goes. Another one: the old one is kept beside it.
        let kept: DraftRecord | null | 'unreadable'
        try { kept = await loadDraft(vault, id) } catch { kept = 'unreadable' }
        if (kept === null) await saveAsNew(vault, record)
        else if (kept === 'unreadable' || !sameDraft(kept, record)) await keepBeside(vault, record)
        if (!await deleteLegacyDraft(this.ports, id, stamp)) throw changedMeanwhile()
      } catch (problem) {
        console.warn('Draft not moved into the vault', problem)
        failed.push(name)
      }
    }
    // The empty plaintext database stays (Codex review 2): deleting it would wait for an old tab's connection and then take
    // whatever that tab saved in the meantime. Its entries are gone, so nothing readable is left in it.
    if (leftover.signature) {
      try {
        const text = await readLegacySignature(this.ports)
        if (text !== null) {
          // A signature remembered in the vault is newer than the old one: it is never replaced. The old one then stays
          // unencrypted and named, until „Löschen …“ removes it after asking; the same one means an earlier move was done.
          const stored = await readItemForChange(vault, 'signature')
          if (stored.text !== null && stored.text !== text) throw new Error('another signature is in the vault')
          if (stored.text === null) await replaceItem(vault, 'signature', text, null)
          if (await readItem(vault, 'signature') !== text) throw new Error('read back differs')
          if (!await deleteLegacySignature(this.ports, text)) throw changedMeanwhile()
        }
      } catch (problem) {
        console.warn('Signature not moved into the vault', problem)
        failed.push('signature')
      }
    }
    if (leftover.stamps) {
      try {
        const { raw, stamps } = readLegacyStamps(this.ports)
        // Gone already (another tab moved them): nothing to write, nothing to name (Gemini review 8).
        if (raw === null) return failed
        let text = ''
        // Stamps another tab saves into the vault meanwhile are merged in, never overwritten.
        for (let round = 0; ; round++) {
          const stored = await readItemForChange(vault, 'stamps')
          const kept: unknown[] = stored.text ? JSON.parse(stored.text) as unknown[] : []
          // A move that stopped after writing must not double the stamps when it runs again.
          const merged = [...new Set([...kept, ...stamps].map(stamp => JSON.stringify(stamp)))]
          // Not all fit beside the vault's own: the old ones stay where they are and are named (Review Codex r3 1).
          if (merged.length > MAX_CUSTOM_STAMPS) throw new Error('too many stamps')
          text = `[${merged.join(',')}]`
          try {
            await replaceItem(vault, 'stamps', text, stored.sealed)
            break
          } catch (problem) {
            if (!(problem instanceof ItemChangedError) || round >= 2) throw problem
          }
        }
        if (await readItem(vault, 'stamps') !== text) throw new Error('read back differs')
        if (!deleteLegacyStamps(this.ports, raw)) throw changedMeanwhile()
      } catch (problem) {
        console.warn('Stamps not moved into the vault', problem)
        failed.push('stamps')
      }
    }
    return failed
  }

  /** „Unverschlüsselt Gespeichertes löschen“: cannot be undone; the caller has asked first. */
  async deleteAll(): Promise<boolean> {
    if (this.state.kind !== 'present') return false
    const { leftover } = this.state
    this.set({ kind: 'deleting', leftover })
    try {
      // Not while another tab moves the same data (Gemini review 8).
      await (this.ports.exclusive ?? (work => work()))(() => deleteAllLeftovers(this.ports))
      await this.check()
      return true
    } catch (problem) {
      console.warn('Old data not deleted', problem)
      await this.check()
      return false
    }
  }
}
