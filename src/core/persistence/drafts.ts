// Draft persistence in the vault (framework-free, ADR-004, T39.1). A draft holds the original PDF bytes plus the full overlay
// state, so closing the tab and reopening restores everything. Multiple drafts live side by side. Everything about a draft is
// sealed: name, page list, overlays, PDF bytes and pictures; only random ids stay readable. Sealing is asynchronous and an
// IndexedDB transaction ends at the first await, so each save reads what exists, seals, then writes in one transaction.
import { isImage, type EditorState, type ImageOverlay, type Overlay } from '../model'
import { migratePages } from '../pages'
import { MessageError, msg } from '../../i18n'
import { ASSETS, BYTES, done, DRAFTS, guard, META, type VaultHandle } from '../vault/vaultDb'
import { seal, sealJson, unseal, unsealJson, type Sealed } from '../vault/sealing'
import { missingNumbers, nextNumber } from './draftNumbers'

export interface DraftRecord extends EditorState {
  id: string
  /** Display name, usually the original file name. */
  name: string
  createdAt: number
  updatedAt: number
  pdfBytes: ArrayBuffer
  /** Open paragraph drafts of „Text ändern“ (ADR-006: no change to the document): key → text as typed. Kept so a tab the phone
   *  puts away loses none; they come back the next time „Text ändern“ opens on this document. */
  sourceDrafts?: Readonly<Record<string, string>>
}

/** Draft metadata for the menu list; the heavy bytes stay outside this record. */
export interface DraftSummary {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  sizeBytes: number
  overlayCount: number
  /** Missing only if a draft has no page list. */
  pageCount?: number
  /** The stored state this entry shows, so deleting it removes only that one (Codex review 4). */
  revision?: DraftRevision
  /** Its running number among drafts of the same name, fixed when it was made (1: the plain name). */
  number?: number
  /** A small picture of its first page (a data URL), stored sealed beside it. */
  preview?: string
}

/** Spec: files beyond this get a warning instead of silent slowness. */
export const DRAFT_SIZE_WARN_BYTES = 50 * 1024 * 1024

type StoredImage = Omit<ImageOverlay, 'dataUrl'> & { imageAssetKey: string[] }
type StoredOverlay = Exclude<Overlay, ImageOverlay> | StoredImage
export const usedSources = ({ pageSources, pages }: Pick<DraftRecord, 'pageSources' | 'pages'>) =>
  (pageSources ?? []).filter(source => pages?.some(page => page.sourceId === source.id || page.revisionOf === source.id))
export const draftSizeBytes = (record: DraftRecord) =>
  record.pdfBytes.byteLength + usedSources(record).reduce((size, source) => size + source.bytes.byteLength, 0)

type StoredDraft = Omit<DraftRecord, 'pdfBytes' | 'overlays' | 'pageSources'> & { format?: number; sizeBytes: number; overlays: StoredOverlay[]; pageSourceIds?: string[] }

/** The format of a stored draft. A change to what a draft stores raises it and adds the step from the old format to the
 *  new one, so drafts saved before still open. */
export const DRAFT_FORMAT = 1
/** `DRAFT_STEPS[n]` turns a draft of format n into format n + 1. Format 0 is a draft saved before the field existed. */
const DRAFT_STEPS: ((stored: StoredDraft) => StoredDraft)[] = [stored => stored]

/** A stored draft in today's format; one from a newer version of the app is refused rather than read wrongly. */
function upToDate(stored: StoredDraft): StoredDraft {
  let format = stored.format ?? 0
  if (format > DRAFT_FORMAT) throw new MessageError(msg('pages.draftTooNew'))
  while (format < DRAFT_FORMAT) stored = { ...DRAFT_STEPS[format](stored), format: ++format }
  return stored
}
/** The picture of an image overlay; `draftId` stays readable so a draft's pictures can be found and removed. */
interface StoredAsset { key: string[]; draftId: string; sealed: Sealed }
const isStoredImage = (overlay: StoredOverlay): overlay is StoredImage => 'imageAssetKey' in overlay
/** Beside a draft's pictures, under names no overlay id takes: its running number and the picture of its first page. Kept
 *  with the pictures so deleting a draft removes them with it, and apart from its metadata so writing them is no new state of
 *  the draft another tab would take for a change. */
const NUMBER = '#number', PREVIEW = '#preview'
const EXTRAS: readonly string[] = [NUMBER, PREVIEW]

/** The picture of a draft's first page; `key` names what it shows, so a changed first page gets a new one. */
export interface DraftPreview { key: string; image: string }

type BytesKey = string | string[]
const metaPlace = (vault: VaultHandle, id: string) => `${vault.id}/drafts/${id}`
const bytesPlace = (vault: VaultHandle, key: BytesKey) => `${vault.id}/bytes/${JSON.stringify(key)}`
const assetPlace = (vault: VaultHandle, key: string[]) => `${vault.id}/assets/${JSON.stringify(key)}`

function request<T>(work: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    work.onsuccess = () => resolve(work.result)
    work.onerror = () => reject(work.error)
  })
}

/** Which bytes and pictures of this draft are already stored: they never change for an id, so they are sealed only once. */
async function storedKeys(vault: VaultHandle, id: string) {
  const transaction = vault.db.transaction([BYTES, ASSETS], 'readonly')
  const bytes = transaction.objectStore(BYTES)
  const [main, sources, assets] = await Promise.all([
    request(bytes.getKey(id)),
    request(bytes.getAllKeys(IDBKeyRange.bound([id], [id, []]))),
    request(transaction.objectStore(ASSETS).index('draftId').getAllKeys(IDBKeyRange.only(id))),
  ])
  await done(transaction)
  return {
    main: main !== undefined,
    sources: new Set(sources.map(key => (key as string[])[1])),
    assets: new Set(assets.map(key => (key as string[])[1])),
  }
}

/** Another tab deleted what this save took as already stored; written now, the draft would lack it. */
class StoredPartGone extends Error {}

/** `onlyNew`: a draft with this id is in the vault already; nothing was written. */
class DraftExistsError extends Error {
  constructor() { super('draft exists') }
}

/** `expected`: another tab saved this draft since this one read or wrote it; nothing was written (Codex review 1). */
export class DraftConflictError extends Error {
  constructor() { super('draft changed in another tab') }
}

/** Which stored state of a draft a record is: the random value of its sealed metadata, new with every write. */
export type DraftRevision = Uint8Array
const revisions = new WeakMap<DraftRecord, DraftRevision>()
/** The stored state a record was read as or written as; undefined for a record that did not come from the vault. */
export const revisionOf = (record: DraftRecord): DraftRevision | undefined => revisions.get(record)
const numbers = new WeakMap<DraftRecord, number>()
/** The running number given to a record when its draft was made; undefined for a later save of a draft numbered before. */
export const numberOf = (record: DraftRecord): number | undefined => numbers.get(record)
const sameRevision = (a: DraftRevision, b: DraftRevision) => a.length === b.length && a.every((byte, index) => byte === b[index])

/**
 * `onlyNew`: writes nothing if a draft with this id is stored already (checked in the writing transaction): `DraftExistsError`.
 * `expected`: writes only over the stored state this tab knows (checked in the writing transaction), else `DraftConflictError`.
 * A draft deleted meanwhile is written whole again.
 */
export async function saveDraft(vault: VaultHandle, draft: Omit<DraftRecord, 'updatedAt'> & { updatedAt?: number }, { onlyNew = false, expected }: { onlyNew?: boolean; expected?: DraftRevision } = {}): Promise<DraftRecord> {
  const record: DraftRecord = { ...draft, updatedAt: draft.updatedAt ?? Date.now() }
  let written: { revision: DraftRevision; number?: number }
  try {
    written = await writeDraft(vault, record, onlyNew, expected)
  } catch (problem) {
    if (!(problem instanceof StoredPartGone)) throw problem
    // Once more, sealing everything that is gone now; a second loss in the same moment fails the save.
    written = await writeDraft(vault, record, onlyNew, expected)
  }
  revisions.set(record, written.revision)
  if (written.number !== undefined) numbers.set(record, written.number)
  return record
}

/** The number for a draft that has none stored: one saved before numbers were (given now, as it was shown), or a new one. */
async function numberFor(vault: VaultHandle, record: DraftRecord): Promise<{ number: number; asset?: StoredAsset }> {
  const drafts = await listDrafts(vault, { previews: false })
  const own = drafts.find(draft => draft.id === record.id)
  if (own?.number !== undefined) return { number: own.number }
  const number = nextNumber(drafts.filter(draft => draft.name === record.name).map(draft => draft.number))
  return { number, asset: await numberAsset(vault, record.id, number) }
}

async function numberAsset(vault: VaultHandle, id: string, number: number): Promise<StoredAsset> {
  const key = [id, NUMBER]
  return { key, draftId: id, sealed: await sealJson(vault.key, assetPlace(vault, key), number) }
}

async function writeDraft(vault: VaultHandle, record: DraftRecord, onlyNew: boolean, expected: DraftRevision | undefined): Promise<{ revision: DraftRevision; number?: number }> {
  const { pdfBytes, overlays, pageSources, ...metadata } = record
  const existing = await storedKeys(vault, record.id)
  const numbered = existing.assets.has(NUMBER) ? null : await numberFor(vault, record)
  const newAssets: StoredAsset[] = []
  const storedOverlays: StoredOverlay[] = []
  for (const overlay of overlays) {
    if (!isImage(overlay)) { storedOverlays.push(overlay); continue }
    const { dataUrl, ...imageMetadata } = overlay
    const imageAssetKey = [record.id, overlay.id]
    // Source is immutable across moves/resizes; autosave only rewrites geometry.
    if (!existing.assets.has(overlay.id)) newAssets.push({ key: imageAssetKey, draftId: record.id, sealed: await sealJson(vault.key, assetPlace(vault, imageAssetKey), dataUrl) })
    storedOverlays.push({ ...imageMetadata, imageAssetKey })
  }
  const activeSources = usedSources({ pageSources, pages: metadata.pages })
  const stored: StoredDraft = { ...metadata, format: DRAFT_FORMAT, overlays: storedOverlays, pageSourceIds: activeSources.map(s => s.id), sizeBytes: draftSizeBytes(record) }
  const sealedMeta = await sealJson(vault.key, metaPlace(vault, record.id), stored)
  // PDF bytes are immutable for a draft ID: written once, later saves only update the sealed metadata.
  const newBytes: [BytesKey, Sealed][] = []
  if (!existing.main) newBytes.push([record.id, await seal(vault.key, bytesPlace(vault, record.id), pdfBytes)])
  for (const source of activeSources) {
    const key = [record.id, source.id]
    if (!existing.sources.has(source.id)) newBytes.push([key, await seal(vault.key, bytesPlace(vault, key), source.bytes)])
  }

  const transaction = vault.db.transaction([META, DRAFTS, BYTES, ASSETS], 'readwrite')
  guard(transaction, vault.id)
  let exists = false, conflict = false, gone = false
  // A request that throws while the write is put together (storage full, a value it cannot keep) aborts it all: the
  // metadata must not be kept without its bytes (Claude r3 5).
  try {
    if (onlyNew) {
      const there = transaction.objectStore(DRAFTS).getKey(record.id)
      there.onsuccess = () => { if (there.result !== undefined && !exists) { exists = true; transaction.abort() } }
    }
    if (expected) {
      // Another tab wrote this draft since: its state stays, and nothing of it is pruned below.
      const there = transaction.objectStore(DRAFTS).get(record.id)
      there.onsuccess = () => {
        const stored = there.result as Sealed | undefined
        if (stored && !sameRevision(stored.iv, expected) && !conflict) { conflict = true; transaction.abort() }
      }
    }
    transaction.objectStore(DRAFTS).put(sealedMeta, record.id)
    const bytesStore = transaction.objectStore(BYTES), assets = transaction.objectStore(ASSETS)
    // What was taken as stored must still be there when this writes, or the draft would point at nothing (Review F).
    const mustExist = (store: IDBObjectStore, key: IDBValidKey) => {
      const check = store.getKey(key)
      check.onsuccess = () => { if (check.result === undefined && !gone) { gone = true; transaction.abort() } }
    }
    if (existing.main) mustExist(bytesStore, record.id)
    for (const source of activeSources) if (existing.sources.has(source.id)) mustExist(bytesStore, [record.id, source.id])
    for (const overlay of overlays) if (isImage(overlay) && existing.assets.has(overlay.id)) mustExist(assets, [record.id, overlay.id])
    for (const [key, sealed] of newBytes) bytesStore.put(sealed, key)
    for (const asset of newAssets) assets.put(asset)
    // A number another tab gave this draft meanwhile stays.
    const numberAsset = numbered?.asset
    if (numberAsset) {
      const there = assets.getKey(numberAsset.key)
      there.onsuccess = () => { if (there.result === undefined) assets.put(numberAsset) }
    }
    // Prune only this draft, atomically with its new metadata. Key cursors avoid reading sealed pictures just to decide.
    const referencedIds = new Set([...EXTRAS, ...overlays.filter(isImage).map(image => image.id)])
    const unusedAssets = assets.index('draftId').openKeyCursor(record.id)
    unusedAssets.onsuccess = () => {
      const cursor = unusedAssets.result
      if (!cursor) return
      if (!referencedIds.has((cursor.primaryKey as string[])[1])) assets.delete(cursor.primaryKey)
      cursor.continue()
    }
    const sourceCursor = bytesStore.openKeyCursor(IDBKeyRange.bound([record.id], [record.id, []]))
    sourceCursor.onsuccess = () => {
      const cursor = sourceCursor.result
      if (!cursor) return
      if (!activeSources.some(s => s.id === (cursor.primaryKey as string[])[1])) bytesStore.delete(cursor.primaryKey)
      cursor.continue()
    }
  } catch (problem) {
    try { transaction.abort() } catch { /* already over */ }
    throw problem
  }
  try {
    await done(transaction)
  } catch (problem) {
    throw exists ? new DraftExistsError() : conflict ? new DraftConflictError() : gone ? new StoredPartGone() : problem
  }
  return { revision: sealedMeta.iv, number: numbered?.number }
}

export async function loadDraft(vault: VaultHandle, id: string): Promise<DraftRecord | null> {
  const transaction = vault.db.transaction([DRAFTS, BYTES, ASSETS], 'readonly')
  const metaRequest = transaction.objectStore(DRAFTS).get(id)
  const bytesRequest = transaction.objectStore(BYTES).get(id)
  const sourcesRequest = transaction.objectStore(BYTES).getAll(IDBKeyRange.bound([id], [id, []]))
  const sourceKeysRequest = transaction.objectStore(BYTES).getAllKeys(IDBKeyRange.bound([id], [id, []]))
  const assetsRequest = transaction.objectStore(ASSETS).index('draftId').getAll(IDBKeyRange.only(id))
  await done(transaction)
  const sealedMeta = metaRequest.result as Sealed | undefined
  if (!sealedMeta) return null
  const stored = upToDate(await unsealJson<StoredDraft>(vault.key, metaPlace(vault, id), sealedMeta))
  const sources = new Map((sourceKeysRequest.result as string[][]).map((key, index) => [key[1], sourcesRequest.result[index] as Sealed]))
  const assets = new Map((assetsRequest.result as StoredAsset[]).map(asset => [asset.key[1], asset]))
  if (stored.overlays.some(overlay => isStoredImage(overlay) && !assets.has(overlay.id))) throw new MessageError(msg('pages.draftImageMissing'))
  if ((stored.pageSourceIds ?? []).some(source => !sources.has(source))) throw new MessageError(msg('pages.draftSourceMissing'))
  const overlays: Overlay[] = []
  for (const overlay of stored.overlays) {
    if (!isStoredImage(overlay)) { overlays.push(overlay); continue }
    const { imageAssetKey, ...imageMetadata } = overlay
    const dataUrl = await unsealJson<string>(vault.key, assetPlace(vault, imageAssetKey), assets.get(overlay.id)!.sealed)
    overlays.push({ ...imageMetadata, dataUrl })
  }
  const pageSources = []
  for (const source of stored.pageSourceIds ?? []) {
    pageSources.push({ id: source, bytes: await unseal(vault.key, bytesPlace(vault, [id, source]), sources.get(source)!) })
  }
  const sealedBytes = bytesRequest.result as Sealed | undefined
  if (!sealedBytes) throw new MessageError(msg('pages.draftPdfMissing'))
  const record: DraftRecord = {
    id: stored.id,
    name: stored.name,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
    overlays,
    formValues: stored.formValues,
    redactionApplied: stored.redactionApplied,
    redactions: stored.redactions,
    pages: stored.pages && migratePages(stored.pages),
    metadata: stored.metadata,
    ...(stored.sourceDrafts ? { sourceDrafts: stored.sourceDrafts } : {}),
    pageSources,
    pdfBytes: await unseal(vault.key, bytesPlace(vault, id), sealedBytes),
  }
  revisions.set(record, sealedMeta.iv)
  return record
}

/** The list „Zuletzt bearbeitet“ and how many entries are missing in it because they do not open. */
interface DraftList { drafts: DraftSummary[]; unreadable: number }

export const listDrafts = async (vault: VaultHandle, options?: { previews?: boolean }): Promise<DraftSummary[]> =>
  (await readDraftList(vault, options)).drafts

/** Reads the list. An entry that does not open (damaged, or from a newer version) is left out, counted and named in the console.
 *  Entries saved before numbers were stored get theirs now, the one they were shown with (stored, so it stays). `previews`:
 *  false leaves the pictures sealed. */
export async function readDraftList(vault: VaultHandle, { previews = true }: { previews?: boolean } = {}): Promise<DraftList> {
  const transaction = vault.db.transaction([DRAFTS, ASSETS], 'readonly')
  const store = transaction.objectStore(DRAFTS), assets = transaction.objectStore(ASSETS)
  const keysRequest = store.getAllKeys(), valuesRequest = store.getAll()
  const extras = new Map<string, { number: IDBRequest; preview?: IDBRequest }>()
  keysRequest.onsuccess = () => {
    for (const key of keysRequest.result as string[]) {
      extras.set(key, { number: assets.get([key, NUMBER]), ...(previews ? { preview: assets.get([key, PREVIEW]) } : {}) })
    }
  }
  await done(transaction)
  const summaries: DraftSummary[] = []
  /** Numbers that no longer open, by the value found: given anew like a missing one, and written over only if still that one. */
  const damaged = new Map<string, Uint8Array>()
  for (const [index, key] of (keysRequest.result as string[]).entries()) {
    try {
      const record = upToDate(await unsealJson<StoredDraft>(vault.key, metaPlace(vault, key), valuesRequest.result[index] as Sealed))
      const { number, preview, damagedNumber } = await unsealExtras(vault, extras.get(key))
      if (damagedNumber) damaged.set(key, damagedNumber)
      summaries.push({
        id: record.id, name: record.name, createdAt: record.createdAt, updatedAt: record.updatedAt,
        sizeBytes: record.sizeBytes, overlayCount: record.overlays.length, pageCount: record.pages?.length,
        revision: (valuesRequest.result[index] as Sealed).iv,
        ...(number === undefined ? {} : { number }), ...(preview ? { preview: preview.image } : {}),
      })
    } catch (problem) {
      console.warn('A saved draft does not open', key, problem)
    }
  }
  const missing = missingNumbers(summaries)
  if (missing.size) {
    for (const summary of summaries) if (missing.has(summary.id)) summary.number = missing.get(summary.id)
    // Shown as before either way; stored, the numbers stay when an entry is deleted. Tried again with the next list.
    await storeNumbers(vault, missing, damaged).catch(problem => console.warn('Draft numbers not stored', problem))
  }
  const drafts = summaries.sort((a, b) => b.updatedAt - a.updatedAt)
  return { drafts, unreadable: keysRequest.result.length - drafts.length }
}

/** A number or picture that does not open is only a missing one: the entry stays in the list. */
async function unsealExtras(vault: VaultHandle, requests: { number: IDBRequest; preview?: IDBRequest } | undefined) {
  const number = requests?.number.result as StoredAsset | undefined, preview = requests?.preview?.result as StoredAsset | undefined
  const opened = number && await unsealJson<number>(vault.key, assetPlace(vault, number.key), number.sealed).then(value => ({ value }), () => null)
  return {
    number: opened?.value,
    damagedNumber: number && !opened ? number.sealed.iv : undefined,
    preview: preview && await unsealJson<DraftPreview>(vault.key, assetPlace(vault, preview.key), preview.sealed).catch(() => undefined),
  }
}

/** Stores numbers for drafts that have none, each only while the draft is there and still has none (checked in the write).
 *  `damaged`: drafts whose number did not open, by the value found; that one is written over, a newer one stays. */
async function storeNumbers(vault: VaultHandle, missing: ReadonlyMap<string, number>, damaged: ReadonlyMap<string, Uint8Array>) {
  const sealed = await Promise.all([...missing].map(([id, number]) => numberAsset(vault, id, number)))
  const transaction = vault.db.transaction([META, DRAFTS, ASSETS], 'readwrite')
  guard(transaction, vault.id)
  const drafts = transaction.objectStore(DRAFTS), assets = transaction.objectStore(ASSETS)
  for (const asset of sealed) {
    const draft = drafts.getKey(asset.draftId), there = assets.get(asset.key), spoilt = damaged.get(asset.draftId)
    there.onsuccess = () => {
      const found = there.result as StoredAsset | undefined
      if (draft.result !== undefined && (found === undefined || (spoilt && sameRevision(found.sealed.iv, spoilt)))) assets.put(asset)
    }
  }
  await done(transaction)
}

/** The stored picture of a draft's first page, null without one or with one that does not open (then drawn anew). */
export async function readPreview(vault: VaultHandle, id: string): Promise<DraftPreview | null> {
  const transaction = vault.db.transaction(ASSETS, 'readonly')
  const request = transaction.objectStore(ASSETS).get([id, PREVIEW])
  await done(transaction)
  const asset = request.result as StoredAsset | undefined
  return asset ? unsealJson<DraftPreview>(vault.key, assetPlace(vault, asset.key), asset.sealed).catch(() => null) : null
}

/** Stores the picture of a draft's first page, sealed. Only while the draft is there (checked in the write): false when it was
 *  deleted meanwhile, and nothing is written. */
export async function savePreview(vault: VaultHandle, id: string, preview: DraftPreview): Promise<boolean> {
  const key = [id, PREVIEW]
  const asset: StoredAsset = { key, draftId: id, sealed: await sealJson(vault.key, assetPlace(vault, key), preview) }
  const transaction = vault.db.transaction([META, DRAFTS, ASSETS], 'readwrite')
  guard(transaction, vault.id)
  let there = false
  const draft = transaction.objectStore(DRAFTS).getKey(id)
  draft.onsuccess = () => {
    there = draft.result !== undefined
    if (there) transaction.objectStore(ASSETS).put(asset)
  }
  await done(transaction)
  return there
}

/** `expected`: deletes only the stored state the person was shown (checked in the deleting transaction), else
 *  `DraftConflictError` and nothing is deleted: another tab saved this draft since (Codex review 4). Its pictures, its number
 *  and the picture of its first page go with it. */
export async function deleteDraft(vault: VaultHandle, id: string, expected?: DraftRevision): Promise<void> {
  const transaction = vault.db.transaction([META, DRAFTS, BYTES, ASSETS], 'readwrite')
  guard(transaction, vault.id)
  let conflict = false
  if (expected) {
    const there = transaction.objectStore(DRAFTS).get(id)
    there.onsuccess = () => {
      const stored = there.result as Sealed | undefined
      if (stored && !sameRevision(stored.iv, expected) && !conflict) { conflict = true; transaction.abort() }
    }
  }
  transaction.objectStore(DRAFTS).delete(id)
  transaction.objectStore(BYTES).delete(id)
  transaction.objectStore(BYTES).delete(IDBKeyRange.bound([id], [id, []]))
  const cursorRequest = transaction.objectStore(ASSETS).index('draftId').openCursor(IDBKeyRange.only(id))
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result
    if (cursor) { cursor.delete(); cursor.continue() }
  }
  try {
    await done(transaction)
  } catch (problem) {
    throw conflict ? new DraftConflictError() : problem
  }
}
