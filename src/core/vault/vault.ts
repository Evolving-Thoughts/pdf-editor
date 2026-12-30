// The vault (Tresor, T39.1): one explicit state instead of loose flags (framework-free, ADR-004). Saving is only possible while
// it is open; every other state answers with a reason. The key lives only in memory of this tab and only in `open`.
import { keyFromPassword, keyFromSecret, PASSWORD_ROUNDS, randomBytes } from './sealing'
import { createVault, keyFits, META, readConfig, VaultChangedError, wipeVault, type VaultConfig, type VaultHandle, type VaultMethod } from './vaultDb'

export type { VaultMethod } from './vaultDb'

/** Why the vault did not open or could not be set up. */
type VaultProblem =
  /** The person closed the passkey dialog. */
  | 'cancelled'
  /** Wrong password, or a passkey that is not the one of this vault. */
  | 'wrongKey'
  /** The passkey was made, but this browser or authenticator gives no key from it (WebAuthn PRF): the password is the way. */
  | 'noPrf'
  /** No passkeys in this browser at all. */
  | 'unsupported'
  /** The browser refuses its storage (private mode, full disk). */
  | 'storage'
  /** The passkey dialog ended otherwise (screen locked, authenticator gone, an error of its own): trying again may work. */
  | 'passkey'
  /** The new passkey is made, but its key was not given yet: one more tap asks for it. */
  | 'confirm'

export type Vault =
  /** Reading whether a vault exists. */
  | { kind: 'checking' }
  /** No vault in this browser: nothing is saved. */
  | { kind: 'none' }
  | { kind: 'locked'; method: VaultMethod }
  /** Waiting for the passkey or deriving the key. `setup`: a new vault is being made. */
  | { kind: 'unlocking'; method: VaultMethod; setup: boolean }
  | { kind: 'open'; method: VaultMethod; handle: VaultHandle }
  /** `method` is null when there is no vault yet (setup failed); acknowledging goes back to none or locked. */
  | { kind: 'failed'; reason: VaultProblem; method: VaultMethod | null }

/** Why a save did not happen: the vault is not open. */
type Closed = Exclude<Vault['kind'], 'open'>

export class VaultClosedError extends Error {
  readonly state: Closed
  constructor(state: Closed) { super(`vault ${state}`); this.state = state }
}

export class KeyProblem extends Error {
  readonly reason: VaultProblem
  constructor(reason: VaultProblem) { super(reason); this.reason = reason }
}

/** The passkey side (WebAuthn), a port so the core runs without a browser. Throws KeyProblem. */
export interface PasskeyPort {
  /** Makes a passkey for this vault and returns the secret it gives for `prfSalt`. */
  create(prfSalt: Uint8Array<ArrayBuffer>): Promise<{ credentialId: Uint8Array<ArrayBuffer>; secret: ArrayBuffer }>
  /** The secret the vault's passkey gives for `prfSalt`. */
  secret(credentialId: Uint8Array<ArrayBuffer>, prfSalt: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer>
  /** Stops the passkey dialog that is asking (locking meanwhile) and gives up a passkey that still waits for its key. */
  cancel?(): void
}

/** Other tabs of this browser hear that the vault was set up or reset (no key, no content). */
interface VaultSignal {
  announce(): void
  listen(onChange: () => void): () => void
}

interface VaultPorts {
  open(): Promise<IDBDatabase>
  passkey: PasskeyPort
  signal?: VaultSignal
  /** Rounds for a new password vault; tests use few. */
  rounds?: number
  /** Asks the browser to keep this site's storage under pressure (`navigator.storage.persist`): after a setup and an unlock. */
  keepStorage?(): Promise<void>
}

/** Asks once whether the browser keeps the stored data when space runs short (Chrome, Firefox; Safari keeps an installed app's
 *  data). A refusal or a missing API changes nothing (Claude 6). */
export async function keepStorage(storage: StorageManager | undefined = globalThis.navigator?.storage): Promise<void> {
  if (!storage?.persist) return
  try {
    if (!await storage.persisted()) await storage.persist()
  } catch {
    // Not granted, or not here: the vault works as before.
  }
}

const problemOf = (error: unknown): VaultProblem => error instanceof KeyProblem ? error.reason : 'storage'

/** The browser closed or lost the database connection (a phone suspending the tab, storage trouble): open it again and retry. */
export const lostConnection = (problem: unknown) =>
  problem instanceof DOMException && (problem.name === 'InvalidStateError' || problem.name === 'UnknownError')

/** Whether a transaction can still be started on this connection (a closed one throws InvalidStateError at once). */
function usable(db: IDBDatabase): boolean {
  try {
    db.transaction(META, 'readonly')
    return true
  } catch {
    return false
  }
}

export class VaultSession {
  state: Vault = { kind: 'checking' }
  private readonly ports: VaultPorts
  private db: IDBDatabase | null = null
  /** Rises with every start, lock and reset: an unlock that ends after one of them does not open anything. */
  private attempt = 0
  private listeners = new Set<() => void>()
  private version = 0
  /** The vault this tab last saw (null: none). A reset is asked about this one and deletes only it. */
  private seen: string | null = null
  /** Opening the connection again for the open vault: one at a time. */
  private reconnecting: Promise<VaultHandle> | null = null
  private lostListeners = new Set<() => void>()

  constructor(ports: VaultPorts) {
    this.ports = ports
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion = (): number => this.version

  private set(state: Vault) {
    this.state = state
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  /** Whether the vault is still open as it is now: false after a lock, a reset (also another tab's) or a new unlock. Work begun
   *  with the open vault (opening a draft) asks it before it shows anything (Codex 3, Gemini 15). */
  openedAs(): () => boolean {
    const attempt = this.attempt, handle = this.handle
    return () => !!handle && this.attempt === attempt && this.handle?.id === handle.id
  }

  /** The vault this tab shows; pass it to `reset` as the one that was asked about. */
  get vaultId(): string | null {
    return this.seen
  }

  /** The open vault, or null. */
  get handle(): VaultHandle | null {
    return this.state.kind === 'open' ? this.state.handle : null
  }

  /** The open vault for a save; any other state throws with its reason. */
  require(): VaultHandle {
    if (this.state.kind !== 'open') throw new VaultClosedError(this.state.kind)
    return this.state.handle
  }

  private async database(): Promise<IDBDatabase> {
    // Closed without a 'close' event (`onversionchange`, a phone suspending the tab): opened again (Gemini 6).
    if (this.db && usable(this.db)) return this.db
    this.db = null
    const db = await this.ports.open()
    // Closed by the browser (not by this tab): the next step opens it again.
    db.addEventListener('close', () => { if (this.db === db) this.db = null })
    return this.db ??= db
  }

  /** The open vault, with a connection that works: one the browser closed (a phone suspending the tab, Claude 4, Codex 13,
   *  Gemini 6) is opened again, and if this vault is still stored the same key goes on. `fresh`: a step just failed on the
   *  connection, so it is opened again even if it looks usable. Gone meanwhile (the browser deleted it, or a reset whose
   *  message this tab missed): this tab shows what is stored now, says it once (`onLost`), and `VaultChangedError`. */
  async ready(fresh = false): Promise<VaultHandle> {
    const handle = this.require()
    if (!fresh && usable(handle.db)) return handle
    this.reconnecting ??= this.reconnect(handle).finally(() => { this.reconnecting = null })
    return this.reconnecting
  }

  private async reconnect(handle: VaultHandle): Promise<VaultHandle> {
    const attempt = this.attempt
    if (this.db === handle.db) { try { this.db.close() } catch { /* closed already */ } this.db = null }
    const db = await this.database()
    const config = await readConfig(db)
    // Locked, reset or unlocked again meanwhile: that state stands.
    if (attempt !== this.attempt || this.state.kind !== 'open' || this.state.handle !== handle) return this.require()
    if (config?.id !== handle.id) {
      await this.start()
      this.lostListeners.forEach(listener => listener())
      throw new VaultChangedError()
    }
    const next: VaultHandle = { db, key: handle.key, id: handle.id }
    this.set({ ...this.state, handle: next })
    return next
  }

  /** The open vault was found gone from this browser while working with it. */
  onLost(listener: () => void): () => void {
    this.lostListeners.add(listener)
    return () => { this.lostListeners.delete(listener) }
  }

  private async config(): Promise<VaultConfig | null> {
    try {
      return await readConfig(await this.database())
    } catch (problem) {
      // A connection closed by another tab's reset: open once more.
      this.db = null
      if (problem instanceof DOMException && problem.name === 'InvalidStateError') return readConfig(await this.database())
      throw problem
    }
  }

  /** Reads whether a vault exists; it starts locked. Follows setups and resets in other tabs. */
  async start(): Promise<void> {
    const attempt = ++this.attempt
    this.set({ kind: 'checking' })
    try {
      const config = await this.config()
      if (attempt !== this.attempt) return
      this.seen = config?.id ?? null
      this.set(config ? { kind: 'locked', method: config.method } : { kind: 'none' })
    } catch {
      if (attempt === this.attempt) this.set({ kind: 'failed', reason: 'storage', method: null })
    }
  }

  connect(): () => void {
    return this.ports.signal?.listen(() => { this.stopAsking(); this.db?.close(); this.db = null; void this.start() }) ?? (() => {})
  }

  /** A passkey dialog that still asks for this tab's attempt is of no use any more (Gemini 10). */
  private stopAsking() {
    if (this.state.kind === 'unlocking' && this.state.method === 'passkey') this.ports.passkey.cancel?.()
  }

  private mayBegin(setup: boolean): boolean {
    const { state } = this
    if (setup) return state.kind === 'none' || (state.kind === 'failed' && state.method === null)
    return state.kind === 'locked' || (state.kind === 'failed' && state.method !== null)
  }

  /** `work` gets whether this attempt still counts; a setup asks it right before writing. It takes the connection only when it
   *  writes, after the passkey dialog or the key derivation: a long wait may see it closed (Gemini 6). */
  private async run(method: VaultMethod, setup: boolean, work: (current: () => boolean) => Promise<VaultHandle>): Promise<boolean> {
    if (!this.mayBegin(setup)) return false
    const attempt = ++this.attempt
    const current = () => attempt === this.attempt
    this.set({ kind: 'unlocking', method, setup })
    try {
      const handle = await work(current)
      if (!current()) {
        // Locked or reset while the vault was being written: it exists now, so this tab shows what is stored.
        if (setup) { this.ports.signal?.announce(); await this.start() }
        return false
      }
      this.seen = handle.id
      this.set({ kind: 'open', method, handle })
      if (setup) this.ports.signal?.announce()
      void this.ports.keepStorage?.()
      return true
    } catch (problem) {
      if (!current()) return false
      // Another tab set up a vault since this one saw none: nothing was written, its vault is shown.
      if (problem instanceof VaultChangedError) { await this.start(); return false }
      this.set({ kind: 'failed', reason: problemOf(problem), method: setup ? null : method })
      return false
    }
  }

  setUpWithPasskey(): Promise<boolean> {
    return this.run('passkey', true, async current => {
      const prfSalt = randomBytes(32), salt = randomBytes(32)
      if (!current()) throw new KeyProblem('cancelled')
      const { credentialId, secret } = await this.ports.passkey.create(prfSalt)
      const key = await keyFromSecret(secret, salt)
      return createVault(await this.database(), key, { method: 'passkey', credentialId, prfSalt, salt }, current)
    })
  }

  setUpWithPassword(password: string): Promise<boolean> {
    return this.run('password', true, async current => {
      if (!password) throw new KeyProblem('wrongKey')
      this.ports.passkey.cancel?.()
      const salt = randomBytes(32), rounds = this.ports.rounds ?? PASSWORD_ROUNDS
      const key = await keyFromPassword(password, salt, rounds)
      return createVault(await this.database(), key, { method: 'password', rounds, salt }, current)
    })
  }

  /** The passkey or the password of this vault. A wrong one opens nothing. */
  unlock(password?: string): Promise<boolean> {
    const method = this.state.kind === 'locked' || this.state.kind === 'failed' ? this.state.method : null
    if (!method) return Promise.resolve(false)
    return this.run(method, false, async current => {
      // Reset or replaced in another tab whose message this tab missed: no „wrong key“, this tab shows what is stored now
      // (Gemini review 5). Read through `config()`, which opens again after another tab's reset closed the connection.
      const config = await this.config()
      if (!config || config.id !== this.seen || config.method !== method) throw new VaultChangedError()
      // Locked while the vault was read: no passkey dialog comes up after it (Gemini 10).
      if (!current()) throw new KeyProblem('cancelled')
      const key = config.method === 'passkey'
        ? await keyFromSecret(await this.ports.passkey.secret(config.credentialId, config.prfSalt), config.salt)
        : await keyFromPassword(password ?? '', config.salt, config.rounds)
      if (!await keyFits(config, key)) throw new KeyProblem('wrongKey')
      return { db: await this.database(), key, id: config.id }
    })
  }

  /** „Sperren“: the key is dropped from memory. An unlock still running opens nothing. */
  lock() {
    const { state } = this
    if (state.kind !== 'open' && state.kind !== 'unlocking') return
    this.attempt += 1
    this.stopAsking()
    if (state.kind === 'unlocking' && state.setup) this.set({ kind: 'none' })
    else this.set({ kind: 'locked', method: state.method })
  }

  /** The message was seen: back to what is stored. */
  acknowledge() {
    if (this.state.kind !== 'failed') return
    if (this.state.reason === 'confirm') this.ports.passkey.cancel?.()
    if (this.state.method) this.set({ kind: 'locked', method: this.state.method })
    else void this.start()
  }

  /**
   * „Tresor zurücksetzen“: every encrypted entry is deleted, then there is no vault. Cannot be undone; the caller has asked
   * about the vault `expected` (`vaultId` before asking). Another vault there by now is not touched: this tab shows it instead.
   */
  async reset(expected: string | null): Promise<boolean> {
    this.stopAsking()
    this.attempt += 1
    try {
      await wipeVault(await this.database(), expected)
    } catch (problem) {
      if (problem instanceof VaultChangedError) { await this.start(); return false }
      // The vault is still there: its way to unlock stays known, also after a failed unlock (Gemini review 15).
      this.set({ kind: 'failed', reason: 'storage', method: 'method' in this.state ? this.state.method : null })
      return false
    }
    this.seen = null
    this.set({ kind: 'none' })
    this.ports.signal?.announce()
    return true
  }
}

/** Work on the open vault: once more with a connection opened again if the browser closed it meanwhile (a phone suspending
 *  the tab, Gemini 6). A failed transaction wrote nothing, so trying again writes nothing twice. */
export async function withConnection<T>(vault: Pick<VaultSession, 'ready'>, work: (handle: VaultHandle) => Promise<T>): Promise<T> {
  try {
    return await work(await vault.ready())
  } catch (problem) {
    if (!lostConnection(problem)) throw problem
    return work(await vault.ready(true))
  }
}

/** Other tabs hear setups and resets. */
export function broadcastVaultSignal(): VaultSignal {
  if (typeof BroadcastChannel === 'undefined') return { announce: () => {}, listen: () => () => {} }
  const channel = new BroadcastChannel('pdf-editor-vault')
  return {
    announce: () => channel.postMessage('changed'),
    listen: onChange => {
      channel.addEventListener('message', onChange)
      return () => channel.removeEventListener('message', onChange)
    },
  }
}
