// The vault database (T39.1, framework-free, ADR-004): one IndexedDB database holds the vault's settings and every sealed
// entry. Only random ids and the settings needed to derive the key lie in it unsealed; names, pages, pictures, signatures and
// details are sealed (sealing.ts).
import { randomBytes, sealText, unsealText, type Sealed } from './sealing'

export const VAULT_DB = 'pdf-editor-vault'
const VERSION = 1
export const META = 'meta'
export const DRAFTS = 'drafts'
export const BYTES = 'draft-bytes'
export const ASSETS = 'image-assets'
export const ITEMS = 'items'
const CONFIG = 'config'
const CHECK_TEXT = 'pdf-editor vault'

export type VaultMethod = 'passkey' | 'password'

/** How the key of this vault is made again. Nothing in it opens the vault without the passkey or the password. */
type VaultSettings = { /** Salt of the key derivation. */ salt: Uint8Array<ArrayBuffer> } & (
  | { method: 'passkey'; credentialId: Uint8Array<ArrayBuffer>; prfSalt: Uint8Array<ArrayBuffer> }
  | { method: 'password'; rounds: number }
)
export type VaultConfig = VaultSettings & {
  /** Random; part of every entry's place, so entries of an earlier vault never open in a new one. */
  id: string
  createdAt: number
  /** Proves the key: opens only with the right one. */
  check: Sealed
}

/** An open vault: the database, the key in memory and the vault it belongs to. */
export interface VaultHandle { db: IDBDatabase; key: CryptoKey; id: string }

/** The vault was reset or set up anew (maybe in another tab) since this key was made: nothing is written with it. */
export class VaultChangedError extends Error {
  constructor() { super('vault changed') }
}

export function openVaultDb(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(VAULT_DB, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of [META, DRAFTS, BYTES, ITEMS]) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name)
      if (!db.objectStoreNames.contains(ASSETS)) db.createObjectStore(ASSETS, { keyPath: 'key' }).createIndex('draftId', 'draftId')
    }
    request.onsuccess = () => {
      // Another tab deletes or upgrades the database (reset): let go, the next step opens it again.
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked'))
  })
}

/** Writes that `guard` stopped because the vault changed. */
const stopped = new WeakSet<IDBTransaction>()

/** A failed transaction always ends in `abort`, and only then does it carry its reason (`error` comes before it is set). */
export function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(stopped.has(transaction) ? new VaultChangedError() : transaction.error ?? new Error('transaction aborted'))
  })
}

export async function readConfig(db: IDBDatabase): Promise<VaultConfig | null> {
  const transaction = db.transaction(META, 'readonly')
  const request = transaction.objectStore(META).get(CONFIG)
  await done(transaction)
  return (request.result as VaultConfig | undefined) ?? null
}

/** Inside a write: aborts it unless the vault is still the one the handle was opened for. */
export function guard(transaction: IDBTransaction, id: string) {
  const request = transaction.objectStore(META).get(CONFIG)
  request.onsuccess = () => {
    if ((request.result as VaultConfig | undefined)?.id !== id) { stopped.add(transaction); transaction.abort() }
  }
}

/** The setup was given up (locked, reset or another start) before anything was written. */
export class SetupAbandonedError extends Error {
  constructor() { super('setup abandoned') }
}

const STORES = [META, DRAFTS, BYTES, ASSETS, ITEMS]

/**
 * Inside a write: runs `then` only if the stored vault is `expected` (null: there is none); otherwise aborts the write as
 * `VaultChangedError`. The check and the write are one transaction, so another tab cannot slip in between.
 */
function whenVaultIs(transaction: IDBTransaction, expected: string | null, then: () => void) {
  const request = transaction.objectStore(META).get(CONFIG)
  request.onsuccess = () => {
    if (((request.result as VaultConfig | undefined)?.id ?? null) !== expected) { stopped.add(transaction); transaction.abort() }
    else then()
  }
}

/**
 * A new vault, only where there is none: if another tab set one up meanwhile, nothing is written (`VaultChangedError`). Entries
 * without settings (none can open) are removed in the same step. `wanted` is asked right before writing: a setup given up by
 * then writes nothing (`SetupAbandonedError`).
 */
export async function createVault(db: IDBDatabase, key: CryptoKey, settings: VaultSettings, wanted: () => boolean = () => true): Promise<VaultHandle> {
  const id = Array.from(randomBytes(16), byte => byte.toString(16).padStart(2, '0')).join('')
  const check = await sealText(key, `${id}/check`, CHECK_TEXT)
  const config: VaultConfig = { ...settings, id, createdAt: Date.now(), check }
  if (!wanted()) throw new SetupAbandonedError()
  const transaction = db.transaction(STORES, 'readwrite')
  let abandoned = false
  whenVaultIs(transaction, null, () => {
    // Asked again right before writing: given up meanwhile (locked, reset), nothing is written (Review Codex r2 8).
    if (!wanted()) { abandoned = true; transaction.abort(); return }
    for (const name of [DRAFTS, BYTES, ASSETS, ITEMS]) transaction.objectStore(name).clear()
    transaction.objectStore(META).put(config, CONFIG)
  })
  try {
    await done(transaction)
  } catch (problem) {
    throw abandoned ? new SetupAbandonedError() : problem
  }
  return { db, key, id }
}

/** Whether the key is the one of this vault. */
export async function keyFits(config: VaultConfig, key: CryptoKey): Promise<boolean> {
  try {
    return await unsealText(key, `${config.id}/check`, config.check) === CHECK_TEXT
  } catch {
    return false
  }
}

/**
 * „Tresor zurücksetzen“: every sealed entry and the settings go. Cannot be undone; the caller has asked first, about the vault
 * `expected`. If another vault lies there by now (set up in another tab meanwhile), nothing is deleted (`VaultChangedError`).
 */
export async function wipeVault(db: IDBDatabase, expected: string | null): Promise<void> {
  const transaction = db.transaction(STORES, 'readwrite')
  whenVaultIs(transaction, expected, () => { for (const name of STORES) transaction.objectStore(name).clear() })
  await done(transaction)
}
