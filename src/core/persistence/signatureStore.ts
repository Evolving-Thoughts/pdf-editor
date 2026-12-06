// The remembered signature lives in a database of its own, apart from the drafts: deleting or
// upgrading drafts never touches it. Unencrypted, like drafts. Framework-free (ADR-004).
import type { SignatureSignal, SignatureStorage } from '../signatureMemory'

const DB_NAME = 'pdf-editor-signature'
const STORE = 'signature'
const KEY = 'saved'

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked'))
  })
}

async function step<T>(factory: IDBFactory, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb(factory)
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export function indexedDbSignatureStorage(factory: IDBFactory = indexedDB): SignatureStorage {
  return {
    read: async () => {
      const value = await step<unknown>(factory, 'readonly', store => store.get(KEY))
      return typeof value === 'string' ? value : null
    },
    write: async text => { await step(factory, 'readwrite', store => store.put(text, KEY)) },
    remove: async () => { await step(factory, 'readwrite', store => store.delete(KEY)) },
  }
}

/** Other tabs of this browser hear that the signature changed (no content is sent). A tab does not hear itself. */
export function broadcastSignatureSignal(): SignatureSignal {
  if (typeof BroadcastChannel === 'undefined') return { announce: () => {}, listen: () => () => {} }
  const channel = new BroadcastChannel(DB_NAME)
  return {
    announce: () => channel.postMessage('changed'),
    listen: onChange => {
      channel.addEventListener('message', onChange)
      return () => channel.removeEventListener('message', onChange)
    },
  }
}
