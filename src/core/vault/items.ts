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
