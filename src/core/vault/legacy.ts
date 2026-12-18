// What earlier versions left unencrypted in this browser (T39.1, framework-free, ADR-004): the drafts database, the signature
// database and own stamps in localStorage. Read only to move it into the vault, and deleted after that or when the person asks.
// Nothing here ever writes plaintext.
import { type ImageOverlay, type Overlay } from '../model'
import { migratePages } from '../pages'
import type { DraftRecord } from '../persistence/drafts'

export const LEGACY_DRAFTS_DB = 'pdf-editor-drafts'
export const LEGACY_SIGNATURE_DB = 'pdf-editor-signature'
export const LEGACY_STAMPS_KEY = 'pdf-editor-stamps'
const STORE = 'drafts', BYTES_STORE = 'draft-bytes', ASSETS_STORE = 'image-assets', SIGNATURE_STORE = 'signature'

type StoredImage = Omit<ImageOverlay, 'dataUrl'> & { imageAssetKey: string[] }
type StoredOverlay = Exclude<Overlay, ImageOverlay> | StoredImage
type StoredDraft = Omit<DraftRecord, 'pdfBytes' | 'overlays' | 'pageSources'> & { overlays: StoredOverlay[]; pageSourceIds?: string[] }
const isStoredImage = (overlay: StoredOverlay): overlay is StoredImage => 'imageAssetKey' in overlay

/** What is left, as the notice names it. */
export interface Leftover {
  drafts: { id: string; name: string }[]
  signature: boolean
  stamps: number
}

export interface LegacyPorts {
  factory: IDBFactory
  storage: Pick<Storage, 'getItem' | 'removeItem'> | undefined
  /** Runs `work` while no other tab of this app runs its own (Web Locks); missing: as it comes. */
  exclusive?: <T>(work: () => Promise<T>) => Promise<T>
}

export const browserLegacyPorts = (): LegacyPorts => ({
  factory: indexedDB,
  storage: (() => { try { return window.localStorage } catch { return undefined } })(),
  exclusive: typeof navigator !== 'undefined' && navigator.locks ? work => navigator.locks.request('pdf-editor-leftovers', work) : undefined,
})

/** Opens a database only if it exists: a missing one is not created. */
function openExisting(factory: IDBFactory, name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    let created = false
    const request = factory.open(name)
    request.onupgradeneeded = event => {
      if (event.oldVersion === 0) { created = true; request.transaction?.abort() }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      if (created) { request.onerror = null; resolve(null) } else reject(request.error)
    }
    request.onblocked = () => reject(new Error('blocked'))
  })
}

function deleteDatabase(factory: IDBFactory, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked'))
  })
}

function all<T>(db: IDBDatabase, store: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains(store)) { resolve([]); return }
    const transaction = db.transaction(store, 'readonly'), request = transaction.objectStore(store).getAll()
    transaction.oncomplete = () => resolve(request.result as T[])
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('transaction aborted'))
  })
}

// Each transaction also ends on abort (a phone suspending the tab can abort without an error): a promise that never settles
// would hold the Web Lock of the move for good (Gemini 6).
async function withDb<T>(ports: LegacyPorts, name: string, work: (db: IDBDatabase) => Promise<T>, empty: T): Promise<T> {
  const db = await openExisting(ports.factory, name)
  if (!db) return empty
  try { return await work(db) } finally { db.close() }
}

/** Throws for stamps that are there but cannot be read: they are not „none“, they stay and are named (Codex review 6). */
function parseStamps(raw: string | null): unknown[] {
  if (raw === null) return []
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new Error('old stamps unreadable')
  return parsed
}
/** How many old stamps there are; unreadable ones count as one entry, so the notice names them. */
function countStamps(raw: string | null): number {
  try { return parseStamps(raw).length } catch { return 1 }
}

export async function findLeftovers(ports: LegacyPorts): Promise<Leftover> {
  const drafts = await withDb(ports, LEGACY_DRAFTS_DB, async db => (await all<StoredDraft>(db, STORE)).map(({ id, name }) => ({ id, name })), [])
  const signature = await withDb(ports, LEGACY_SIGNATURE_DB, async db => (await all<unknown>(db, SIGNATURE_STORE)).some(value => typeof value === 'string'), false)
  return { drafts, signature, stamps: countStamps(ports.storage?.getItem(LEGACY_STAMPS_KEY) ?? null) }
}

export const isEmpty = (leftover: Leftover) => !leftover.drafts.length && !leftover.signature && !leftover.stamps

/** The same JSON for the same value, whatever the order of its keys. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, inner: unknown) => inner && typeof inner === 'object' && !Array.isArray(inner)
    ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    : inner)
}

/** A plaintext draft as read, with what it was then: an old tab that saves it again changes `stamp` (its time, its objects). */
export interface LegacyDraft { record: DraftRecord; stamp: string }

export async function readLegacyDraft(ports: LegacyPorts, id: string): Promise<LegacyDraft | null> {
  return withDb(ports, LEGACY_DRAFTS_DB, db => new Promise<LegacyDraft | null>((resolve, reject) => {
    // Before version 4 objects pointed at page positions; those versions dropped such drafts, so they are not moved.
    if (db.version < 4) { reject(new Error('draft from before page identity')); return }
    const transaction = db.transaction([STORE, BYTES_STORE, ASSETS_STORE], 'readonly')
    const storedRequest = transaction.objectStore(STORE).get(id)
    const bytesRequest = transaction.objectStore(BYTES_STORE).get(id)
    const sources = new Map<string, IDBRequest<ArrayBuffer | undefined>>()
    const assets = new Map<string, IDBRequest<{ dataUrl: string } | undefined>>()
    storedRequest.onsuccess = () => {
      const stored = storedRequest.result as StoredDraft | undefined
      for (const source of stored?.pageSourceIds ?? []) sources.set(source, transaction.objectStore(BYTES_STORE).get([id, source]))
      for (const overlay of stored?.overlays ?? []) if (isStoredImage(overlay)) assets.set(overlay.id, transaction.objectStore(ASSETS_STORE).get(overlay.imageAssetKey))
    }
    transaction.oncomplete = () => {
      const stored = storedRequest.result as StoredDraft | undefined
      const bytes = bytesRequest.result as ArrayBuffer | undefined
      if (!stored) { resolve(null); return }
      // Its record without its PDF cannot be moved; it is named, not skipped (Gemini review 14).
      if (!bytes || [...sources.values()].some(request => !request.result) || stored.overlays.some(o => isStoredImage(o) && !assets.get(o.id)?.result)) {
        reject(new Error('incomplete draft'))
        return
      }
      const overlays: Overlay[] = stored.overlays.map(overlay => {
        if (!isStoredImage(overlay)) return overlay
        const { imageAssetKey, ...image } = overlay
        void imageAssetKey
        return { ...image, dataUrl: assets.get(overlay.id)!.result!.dataUrl }
      })
      resolve({
        stamp: canonical(stored),
        record: {
          id: stored.id, name: stored.name, createdAt: stored.createdAt, updatedAt: stored.updatedAt, overlays,
          formValues: stored.formValues, redactionApplied: stored.redactionApplied, redactions: stored.redactions,
          pages: stored.pages && migratePages(stored.pages), metadata: stored.metadata,
          pageSources: [...sources].map(([source, request]) => ({ id: source, bytes: request.result! })), pdfBytes: bytes,
        },
      })
    }
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('transaction aborted'))
  }), null)
}

/**
 * Removes one plaintext draft with its bytes and pictures, but only as it was moved (`stamp`): checked and deleted in one
 * transaction, so a version an old tab saved meanwhile stays (false) and moves the next time. Gone already: true.
 */
export async function deleteLegacyDraft(ports: LegacyPorts, id: string, stamp: string): Promise<boolean> {
  return withDb(ports, LEGACY_DRAFTS_DB, db => new Promise<boolean>((resolve, reject) => {
    let changed = false
    const transaction = db.transaction([STORE, BYTES_STORE, ASSETS_STORE], 'readwrite')
    const now = transaction.objectStore(STORE).get(id)
    now.onsuccess = () => {
      if (now.result === undefined) return
      if (canonical(now.result) !== stamp) { changed = true; return }
      transaction.objectStore(STORE).delete(id)
      transaction.objectStore(BYTES_STORE).delete(IDBKeyRange.only(id))
      transaction.objectStore(BYTES_STORE).delete(IDBKeyRange.bound([id], [id, []]))
      const cursor = transaction.objectStore(ASSETS_STORE).index('draftId').openCursor(IDBKeyRange.only(id))
      cursor.onsuccess = () => { const c = cursor.result; if (c) { c.delete(); c.continue() } }
    }
    transaction.oncomplete = () => resolve(!changed)
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('transaction aborted'))
  }), true)
}

export async function readLegacySignature(ports: LegacyPorts): Promise<string | null> {
  return withDb(ports, LEGACY_SIGNATURE_DB, async db => (await all<unknown>(db, SIGNATURE_STORE)).find(value => typeof value === 'string') as string | undefined ?? null, null)
}

/** Own stamps as stored (the text, to compare before removing) and as read. Throws when they cannot be read. */
export function readLegacyStamps(ports: LegacyPorts): { raw: string | null; stamps: unknown[] } {
  const raw = ports.storage?.getItem(LEGACY_STAMPS_KEY) ?? null
  return { raw, stamps: parseStamps(raw) }
}

/**
 * Removes the plaintext signature, but only if it is still `text`: checked and removed in one transaction, so one an old tab
 * remembered meanwhile stays (false). The empty database is left; deleting it would wait for that tab and could take its next save.
 */
export async function deleteLegacySignature(ports: LegacyPorts, text: string): Promise<boolean> {
  return withDb(ports, LEGACY_SIGNATURE_DB, db => new Promise<boolean>((resolve, reject) => {
    if (!db.objectStoreNames.contains(SIGNATURE_STORE)) { resolve(true); return }
    let changed = false
    const transaction = db.transaction(SIGNATURE_STORE, 'readwrite'), store = transaction.objectStore(SIGNATURE_STORE)
    const keys = store.getAllKeys(), values = store.getAll()
    values.onsuccess = () => {
      if (values.result.some(value => typeof value === 'string' && value !== text)) { changed = true; return }
      for (const key of keys.result) store.delete(key)
    }
    transaction.oncomplete = () => resolve(!changed)
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error('transaction aborted'))
  }), true)
}

/** Removes the plaintext stamps if they are still `raw`; changed in an old tab meanwhile, they stay (false). */
export function deleteLegacyStamps(ports: LegacyPorts, raw?: string | null): boolean {
  if (raw !== undefined && (ports.storage?.getItem(LEGACY_STAMPS_KEY) ?? null) !== raw) return false
  ports.storage?.removeItem(LEGACY_STAMPS_KEY)
  return true
}

/** „Unverschlüsselte Daten löschen“: everything plaintext goes, without moving it. Cannot be undone; the caller has asked first. */
export async function deleteAllLeftovers(ports: LegacyPorts): Promise<void> {
  await deleteDatabase(ports.factory, LEGACY_DRAFTS_DB)
  await deleteDatabase(ports.factory, LEGACY_SIGNATURE_DB)
  deleteLegacyStamps(ports)
}
