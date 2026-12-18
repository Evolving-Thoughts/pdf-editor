// The signature remembered in this browser (T22.5): one explicit state, and one queue so that saving,
// deleting and loading never overtake each other. Framework-free (ADR-004); the storage is a port.
import { MAX_SIGNATURE_BYTES, parseSignature, serializeSignature, type Signature } from './signature'
import { msg, type Msg } from '../i18n'
import { VaultClosedError } from './vault/vault'

export interface SignatureStorage {
  read(): Promise<string | null>
  write(text: string): Promise<void>
  remove(): Promise<void>
}

/** Other tabs of this browser: they hear that the remembered signature changed, nothing more. */
export interface SignatureSignal {
  announce(): void
  listen(onChange: () => void): () => void
}

export type MemoryState =
  | { kind: 'loading' }
  | { kind: 'none' }
  /** The vault is not open (T39.1): whether a signature is remembered is not known until it is. */
  | { kind: 'locked' }
  | { kind: 'present'; signature: Signature }
  /** `signature` is what is still stored (null when unknown after a failed load). */
  | { kind: 'failed'; action: 'load' | 'save' | 'delete'; message: Msg; signature: Signature | null }

const MESSAGES = {
  load: msg('objects.signature.loadFailed'),
  save: msg('objects.signature.saveFailed'),
  saveLocked: msg('objects.signature.saveNeedsVault'),
  delete: msg('objects.signature.deleteFailed'),
}

export class SignatureMemory {
  state: MemoryState = { kind: 'loading' }
  private storage: SignatureStorage
  private queue: Promise<void> = Promise.resolve()
  private listeners = new Set<() => void>()
  private version = 0
  private signal: SignatureSignal | null

  constructor(storage: SignatureStorage, signal: SignatureSignal | null = null) {
    this.storage = storage
    this.signal = signal
  }

  /** Follows changes made in other tabs until the returned function is called. */
  connect(): () => void {
    return this.signal?.listen(() => void this.refresh()) ?? (() => {})
  }

  /** Resolves when everything asked for so far is done. */
  settled(): Promise<void> {
    return this.queue
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = (): number => this.version

  /** The signature that can be set again right now, if any. */
  get saved(): Signature | null {
    return this.state.kind === 'present' || this.state.kind === 'failed' ? this.state.signature : null
  }

  private set(state: MemoryState) {
    this.state = state
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  private run(step: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(step, step)
    return this.queue
  }

  load(): Promise<void> {
    return this.run(async () => {
      try {
        const text = await this.storage.read()
        const signature = text === null ? null : parseSignature(text)
        this.set(signature ? { kind: 'present', signature } : { kind: 'none' })
      } catch (problem) {
        if (problem instanceof VaultClosedError) this.set({ kind: 'locked' })
        else this.set({ kind: 'failed', action: 'load', message: MESSAGES.load, signature: null })
      }
    })
  }

  /** Another tab changed what is stored: read it again. A message still to be seen stays, with the new signature
   *  behind it; if reading fails, what is known stays (the other tab said its own problem). */
  private refresh(): Promise<void> {
    return this.run(async () => {
      let signature: Signature | null
      try {
        const text = await this.storage.read()
        signature = text === null ? null : parseSignature(text)
      } catch {
        return
      }
      if (this.state.kind === 'failed') this.set({ ...this.state, signature })
      else this.set(signature ? { kind: 'present', signature } : { kind: 'none' })
    })
  }

  save(signature: Signature): Promise<void> {
    return this.run(async () => {
      const kept = this.saved
      const text = serializeSignature(signature)
      try {
        if (text.length > MAX_SIGNATURE_BYTES) throw new Error('too large')
        await this.storage.write(text)
        this.set({ kind: 'present', signature })
        this.signal?.announce()
      } catch (problem) {
        this.set({ kind: 'failed', action: 'save', message: problem instanceof VaultClosedError ? MESSAGES.saveLocked : MESSAGES.save, signature: kept })
      }
    })
  }

  remove(): Promise<void> {
    return this.run(async () => {
      const kept = this.saved
      try {
        await this.storage.remove()
        this.set({ kind: 'none' })
        this.signal?.announce()
      } catch {
        this.set({ kind: 'failed', action: 'delete', message: MESSAGES.delete, signature: kept })
      }
    })
  }

  /** The message was seen: back to what is stored. */
  acknowledge() {
    if (this.state.kind !== 'failed') return
    this.set(this.state.signature ? { kind: 'present', signature: this.state.signature } : { kind: 'none' })
  }
}
