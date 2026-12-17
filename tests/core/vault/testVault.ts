// Shared by tests that store something: a vault with a known password and few rounds, and a search through every browser store.
import { keyFromPassword, randomBytes } from '../../../src/core/vault/sealing'
import { createVault, openVaultDb, readConfig, VAULT_DB, wipeVault, type VaultHandle } from '../../../src/core/vault/vaultDb'
import { KeyProblem, VaultSession, type PasskeyPort } from '../../../src/core/vault/vault'

const opened: IDBDatabase[] = []

/** A fresh, open vault (everything stored before is gone). */
export async function openTestVault(): Promise<VaultHandle> {
  const db = await openVaultDb()
  opened.push(db)
  await wipeVault(db, (await readConfig(db))?.id ?? null)
  const salt = randomBytes(16)
  return createVault(db, await keyFromPassword('test', salt, 1000), { method: 'password', rounds: 1000, salt })
}

export function deleteDatabase(name: string): Promise<void> {
  return new Promise(resolve => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = request.onerror = request.onblocked = () => resolve()
  })
}

let kept: { key: CryptoKey; id: string } | null = null

/** For tests of drafts: the vault of this test file, made on first use and opened again with the same key afterwards, like a
 *  reload with the vault unlocked. `close` lets go of the connection. */
let connection: IDBDatabase | null = null
export async function openDraftDb(): Promise<VaultHandle & { close(): void }> {
  const db = connection ??= await openVaultDb()
  db.onversionchange = () => { db.close(); if (connection === db) connection = null }
  const config = await readConfig(db)
  if (!kept || config?.id !== kept.id) {
    await wipeVault(db, config?.id ?? null)
    const salt = randomBytes(16)
    const made = await createVault(db, await keyFromPassword('test', salt, 1000), { method: 'password', rounds: 1000, salt })
    kept = { key: made.key, id: made.id }
  }
  return { db, key: kept.key, id: kept.id, close: () => { db.close(); if (connection === db) connection = null } }
}

/** Closes every handle, so the next test starts with no vault. */
export async function closeTestVaults() {
  opened.splice(0).forEach(db => db.close())
  await deleteDatabase(VAULT_DB)
}

/** A passkey without a browser: the same secret for the same salt, as long as it is not „deleted“. */
export function fakePasskey() {
  let deviceSecret: Uint8Array<ArrayBuffer> | null = null
  const port = {
    cancelNext: false,
    prf: true,
    created: 0,
    async create(prfSalt: Uint8Array<ArrayBuffer>) {
      if (port.cancelNext) { port.cancelNext = false; throw new KeyProblem('cancelled') }
      if (!port.prf) throw new KeyProblem('noPrf')
      deviceSecret = randomBytes(32)
      port.created += 1
      return { credentialId: randomBytes(16), secret: await port.secret(new Uint8Array(0), prfSalt) }
    },
    async secret(_id: Uint8Array<ArrayBuffer>, prfSalt: Uint8Array<ArrayBuffer>) {
      if (!deviceSecret) throw new KeyProblem('cancelled')
      const key = await crypto.subtle.importKey('raw', deviceSecret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      return crypto.subtle.sign('HMAC', key, prfSalt)
    },
    /** The passkey is gone (deleted in the password manager). */
    lose() { deviceSecret = null },
  }
  return port satisfies PasskeyPort & Record<string, unknown>
}

export const newSession = (passkey: PasskeyPort = fakePasskey()) => new VaultSession({ open: () => openVaultDb(), passkey, rounds: 1000 })

/** Every value in every IndexedDB database of this test, as bytes. */
async function everyStoredValue(): Promise<Uint8Array[]> {
  const found: Uint8Array[] = []
  const collect = (value: unknown): void => {
    if (value === null || value === undefined) return
    if (typeof value === 'string') found.push(new TextEncoder().encode(value))
    else if (value instanceof ArrayBuffer) found.push(new Uint8Array(value))
    else if (ArrayBuffer.isView(value)) found.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
    else if (Array.isArray(value)) value.forEach(collect)
    else if (typeof value === 'object') Object.values(value).forEach(collect)
    else found.push(new TextEncoder().encode(String(value)))
  }
  for (const { name } of await indexedDB.databases()) {
    if (!name) continue
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      for (const store of Array.from(db.objectStoreNames)) {
        const transaction = db.transaction(store, 'readonly')
        const values = transaction.objectStore(store).getAll(), keys = transaction.objectStore(store).getAllKeys()
        await new Promise(resolve => { transaction.oncomplete = resolve })
        collect(values.result)
        collect(keys.result)
      }
    } finally {
      db.close()
    }
  }
  return found
}

const contains = (haystack: Uint8Array, needle: Uint8Array) => {
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (haystack[i + j] !== needle[j]) continue outer
    return true
  }
  return false
}

/** The needles (texts or bytes) found anywhere in IndexedDB or in the given key-value storage. */
export async function plaintextFound(needles: (string | Uint8Array)[], storage?: Map<string, string>): Promise<string[]> {
  const stored = [...await everyStoredValue(), ...[...storage?.entries() ?? []].flat().map(text => new TextEncoder().encode(text))]
  return needles
    .map(needle => typeof needle === 'string' ? { label: needle, bytes: new TextEncoder().encode(needle) } : { label: `${needle.length} bytes`, bytes: needle })
    .filter(({ bytes }) => stored.some(value => contains(value, bytes)))
    .map(({ label }) => label)
}

/** localStorage as a Map, for the legacy ports. */
export const mapStorage = (map: Map<string, string>) => ({
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => { map.set(key, value) },
  removeItem: (key: string) => { map.delete(key) },
})
