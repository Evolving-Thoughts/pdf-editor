// Small sealed entries in the vault (T39.1): the remembered signature, own stamps, own details. Framework-free (ADR-004).
import { done, guard, ITEMS, META, type VaultHandle } from './vaultDb'
import { sealText, unsealText, type Sealed } from './sealing'

export type ItemName = 'signature' | 'stamps' | 'profile'

const place = (vault: VaultHandle, name: ItemName) => `${vault.id}/items/${name}`

export async function readItem(vault: VaultHandle, name: ItemName): Promise<string | null> {
  const transaction = vault.db.transaction(ITEMS, 'readonly')
  const request = transaction.objectStore(ITEMS).get(name)
  await done(transaction)
  const sealed = request.result as Sealed | undefined
  return sealed ? unsealText(vault.key, place(vault, name), sealed) : null
}

export async function writeItem(vault: VaultHandle, name: ItemName, text: string): Promise<void> {
  const sealed = await sealText(vault.key, place(vault, name), text)
  const transaction = vault.db.transaction([META, ITEMS], 'readwrite')
  guard(transaction, vault.id)
  transaction.objectStore(ITEMS).put(sealed, name)
  await done(transaction)
}

export async function removeItem(vault: VaultHandle, name: ItemName): Promise<void> {
  const transaction = vault.db.transaction([META, ITEMS], 'readwrite')
  guard(transaction, vault.id)
  transaction.objectStore(ITEMS).delete(name)
  await done(transaction)
}

/** Another tab wrote the entry since it was read: nothing was written. */
export class ItemChangedError extends Error {
  constructor() { super('item changed') }
}

const sameBytes = (a: ArrayBuffer | Uint8Array, b: ArrayBuffer | Uint8Array) => {
  const x = new Uint8Array(a instanceof Uint8Array ? a.buffer.slice(a.byteOffset, a.byteOffset + a.byteLength) : a)
  const y = new Uint8Array(b instanceof Uint8Array ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b)
  return x.length === y.length && x.every((byte, index) => byte === y[index])
}
const sameSealed = (a: Sealed | undefined, b: Sealed | null) =>
  !a || !b ? !a && !b : sameBytes(a.iv, b.iv) && sameBytes(a.data, b.data)

/** The entry with what lies stored for it, so a later `replaceItem` can tell whether another tab wrote it meanwhile. */
export async function readItemForChange(vault: VaultHandle, name: ItemName): Promise<{ text: string | null; sealed: Sealed | null }> {
  const transaction = vault.db.transaction(ITEMS, 'readonly')
  const request = transaction.objectStore(ITEMS).get(name)
  await done(transaction)
  const sealed = (request.result as Sealed | undefined) ?? null
  return { text: sealed ? await unsealText(vault.key, place(vault, name), sealed) : null, sealed }
}

/** Writes the entry only if it is still `previous` (null: there was none); otherwise `ItemChangedError` and nothing written.
 *  Returns what now lies stored, for the next `replaceItem`. */
export async function replaceItem(vault: VaultHandle, name: ItemName, text: string, previous: Sealed | null): Promise<Sealed> {
  const sealed = await sealText(vault.key, place(vault, name), text)
  const transaction = vault.db.transaction([META, ITEMS], 'readwrite')
  guard(transaction, vault.id)
  let changed = false
  const store = transaction.objectStore(ITEMS), now = store.get(name)
  now.onsuccess = () => {
    if (sameSealed(now.result as Sealed | undefined, previous)) store.put(sealed, name)
    else { changed = true; transaction.abort() }
  }
  try {
    await done(transaction)
  } catch (problem) {
    throw changed ? new ItemChangedError() : problem
  }
  return sealed
}
