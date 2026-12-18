// The remembered signature lives sealed in the vault (T39.1), apart from the drafts: deleting drafts never touches it.
// Framework-free (ADR-004).
import type { SignatureSignal, SignatureStorage } from '../signatureMemory'
import { readItem, removeItem, writeItem } from '../vault/items'
import type { VaultSession } from '../vault/vault'

/** Reading, saving and deleting need the open vault; otherwise they throw VaultClosedError. */
export function vaultSignatureStorage(vault: Pick<VaultSession, 'ready'>): SignatureStorage {
  return {
    read: async () => readItem(await vault.ready(), 'signature'),
    write: async text => writeItem(await vault.ready(), 'signature', text),
    remove: async () => removeItem(await vault.ready(), 'signature'),
  }
}

/** Other tabs of this browser hear that the signature changed (no content is sent). A tab does not hear itself. */
export function broadcastSignatureSignal(): SignatureSignal {
  if (typeof BroadcastChannel === 'undefined') return { announce: () => {}, listen: () => () => {} }
  const channel = new BroadcastChannel('pdf-editor-signature')
  return {
    announce: () => channel.postMessage('changed'),
    listen: onChange => {
      channel.addEventListener('message', onChange)
      return () => channel.removeEventListener('message', onChange)
    },
  }
}
