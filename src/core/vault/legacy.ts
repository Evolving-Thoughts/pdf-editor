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
}

export const browserLegacyPorts = (): LegacyPorts => ({
  factory: indexedDB,
  storage: (() => { try { return window.localStorage } catch { return undefined } })(),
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
    transaction.onerror = () => reject(transaction.error)
  })
}

async function withDb<T>(ports: LegacyPorts, name: string, work: (db: IDBDatabase) => Promise<T>, empty: T): Promise<T> {
  const db = await openExisting(ports.factory, name)
  if (!db) return empty
  try { return await work(db) } finally { db.close() }
}

function readStamps(ports: LegacyPorts): unknown[] {
  try {
    const parsed: unknown = JSON.parse(ports.storage?.getItem(LEGACY_STAMPS_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export async function findLeftovers(ports: LegacyPorts): Promise<Leftover> {
  const drafts = await withDb(ports, LEGACY_DRAFTS_DB, async db => (await all<StoredDraft>(db, STORE)).map(({ id, name }) => ({ id, name })), [])
  const signature = await withDb(ports, LEGACY_SIGNATURE_DB, async db => (await all<unknown>(db, SIGNATURE_STORE)).some(value => typeof value === 'string'), false)
  return { drafts, signature, stamps: readStamps(ports).length }
}

export const isEmpty = (leftover: Leftover) => !leftover.drafts.length && !leftover.signature && !leftover.stamps

export async function readLegacyDraft(ports: LegacyPorts, id: string): Promise<DraftRecord | null> {
  return withDb(ports, LEGACY_DRAFTS_DB, db => new Promise<DraftRecord | null>((resolve, reject) => {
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
      if (!stored || !bytes) { resolve(null); return }
      if ([...sources.values()].some(request => !request.result) || stored.overlays.some(o => isStoredImage(o) && !assets.get(o.id)?.result)) {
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
        id: stored.id, name: stored.name, createdAt: stored.createdAt, updatedAt: stored.updatedAt, overlays,
        formValues: stored.formValues, redactionApplied: stored.redactionApplied, redactions: stored.redactions,
        pages: stored.pages && migratePages(stored.pages), metadata: stored.metadata,
        pageSources: [...sources].map(([source, request]) => ({ id: source, bytes: request.result! })), pdfBytes: bytes,
      })
    }
    transaction.onerror = () => reject(transaction.error)
  }), null)
}

/** Removes one plaintext draft with its bytes and pictures. */
export async function deleteLegacyDraft(ports: LegacyPorts, id: string): Promise<void> {
  await withDb(ports, LEGACY_DRAFTS_DB, db => new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([STORE, BYTES_STORE, ASSETS_STORE], 'readwrite')
    transaction.objectStore(STORE).delete(id)
    transaction.objectStore(BYTES_STORE).delete(IDBKeyRange.only(id))
    transaction.objectStore(BYTES_STORE).delete(IDBKeyRange.bound([id], [id, []]))
    const cursor = transaction.objectStore(ASSETS_STORE).index('draftId').openCursor(IDBKeyRange.only(id))
    cursor.onsuccess = () => { const c = cursor.result; if (c) { c.delete(); c.continue() } }
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  }), undefined)
}

export async function readLegacySignature(ports: LegacyPorts): Promise<string | null> {
  return withDb(ports, LEGACY_SIGNATURE_DB, async db => (await all<unknown>(db, SIGNATURE_STORE)).find(value => typeof value === 'string') as string | undefined ?? null, null)
}

export const readLegacyStamps = (ports: LegacyPorts) => readStamps(ports)

/** Removes the plaintext signature database. */
export const deleteLegacySignature = (ports: LegacyPorts) => deleteDatabase(ports.factory, LEGACY_SIGNATURE_DB)

export function deleteLegacyStamps(ports: LegacyPorts) {
  ports.storage?.removeItem(LEGACY_STAMPS_KEY)
}

/** Once no plaintext draft is left, the empty database goes too. */
export async function dropEmptyLegacyDrafts(ports: LegacyPorts): Promise<void> {
  const left = await withDb(ports, LEGACY_DRAFTS_DB, async db => (await all<unknown>(db, STORE)).length, 0)
  if (!left) await deleteDatabase(ports.factory, LEGACY_DRAFTS_DB)
}

/** „Unverschlüsselte Daten löschen“: everything plaintext goes, without moving it. Cannot be undone; the caller has asked first. */
export async function deleteAllLeftovers(ports: LegacyPorts): Promise<void> {
  await deleteDatabase(ports.factory, LEGACY_DRAFTS_DB)
  await deleteDatabase(ports.factory, LEGACY_SIGNATURE_DB)
  deleteLegacyStamps(ports)
}
