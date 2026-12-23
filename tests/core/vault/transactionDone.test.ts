// A browser fires `error` on a transaction before its `error` is set, and only then `abort`: a full storage must keep its name
// (QuotaExceededError), or nobody can say what helps. fake-indexeddb sets both at once, so the order is played by hand here.
import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { deleteLegacyDraft, deleteLegacySignature, findLeftovers, LEGACY_DRAFTS_DB, LEGACY_SIGNATURE_DB, readLegacyDraft, type LegacyPorts } from '../../../src/core/vault/legacy'
import { done } from '../../../src/core/vault/vaultDb'

type Handlers = { error: DOMException | null; onerror?: ((event: unknown) => void) | null; onabort?: ((event: unknown) => void) | null }
/** The events of a failed request as a browser sends them. */
function failLikeABrowser(transaction: Handlers, problem: DOMException) {
  transaction.error = null
  transaction.onerror?.({ target: { error: problem } })
  transaction.error = problem
  transaction.onabort?.({ target: transaction })
}
const full = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError')

test('a transaction that fails on a full storage rejects with that reason', async () => {
  const transaction: Handlers = { error: null }
  const ended = done(transaction as unknown as IDBTransaction)
  failLikeABrowser(transaction, full())
  await expect(ended).rejects.toMatchObject({ name: 'QuotaExceededError' })
})

test('a storage found full only at the commit (abort without an error event) keeps its reason too', async () => {
  const transaction: Handlers = { error: null }
  const ended = done(transaction as unknown as IDBTransaction)
  transaction.error = full()
  transaction.onabort?.({ target: transaction })
  await expect(ended).rejects.toMatchObject({ name: 'QuotaExceededError' })
})

test('old plaintext data: every read and delete names the reason of a failed transaction', async () => {
  const make = (name: string, version: number, stores: string[]) => new Promise<void>(resolve => {
    const request = indexedDB.open(name, version)
    request.onupgradeneeded = () => { for (const store of stores) request.result.createObjectStore(store) }
    request.onsuccess = () => { request.result.close(); resolve() }
  })
  await make(LEGACY_DRAFTS_DB, 4, ['drafts', 'draft-bytes', 'image-assets'])
  await make(LEGACY_SIGNATURE_DB, 1, ['signature'])
  const ports: LegacyPorts = { factory: indexedDB, storage: undefined }
  // Every transaction fails: its handlers get the events in a browser's order instead of its own.
  const real = IDBDatabase.prototype.transaction
  const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...args) {
    const inner = real.apply(this, args)
    const played: Handlers = { error: null }
    queueMicrotask(() => queueMicrotask(() => failLikeABrowser(played, new DOMException('lost', 'UnknownError'))))
    return Object.assign(played, { objectStore: (name: string) => inner.objectStore(name) }) as unknown as IDBTransaction
  })
  try {
    for (const work of [() => findLeftovers(ports), () => readLegacyDraft(ports, 'a'), () => deleteLegacyDraft(ports, 'a', ''), () => deleteLegacySignature(ports, '')])
      await expect(work()).rejects.toMatchObject({ name: 'UnknownError' })
  } finally { spy.mockRestore() }
})
