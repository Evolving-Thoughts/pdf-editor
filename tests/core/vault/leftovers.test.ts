import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { listDrafts, loadDraft, saveDraft } from '../../../src/core/persistence/drafts'
import { readItem, writeItem } from '../../../src/core/vault/items'
import { sealText } from '../../../src/core/vault/sealing'
import { LeftoverSession } from '../../../src/core/vault/leftovers'
import { findLeftovers, LEGACY_DRAFTS_DB, LEGACY_SIGNATURE_DB, LEGACY_STAMPS_KEY, readLegacyDraft, type LegacyPorts } from '../../../src/core/vault/legacy'
import { closeTestVaults, deleteDatabase, mapStorage, openTestVault, plaintextFound } from './testVault'

const PDF = new TextEncoder().encode('%PDF-1.4 Alte Rechnung Mustermann %%EOF')
const SIGNATURE = '{"v":1,"ink":{"kind":"strokes","strokes":[[{"x":0.987654,"y":0.5}]]}}'
const STAMPS = '[{"text":"Geprüft J. Mustermann","color":"#b00020","dated":false}]'

/** Writes plaintext as the versions before T39.1 did (drafts v4, signature v1). */
async function writeOldData(drafts: { id: string; name: string; images?: boolean }[]) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(LEGACY_DRAFTS_DB, 4)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('drafts', { keyPath: 'id' })
      db.createObjectStore('draft-bytes')
      db.createObjectStore('image-assets', { keyPath: 'key' }).createIndex('draftId', 'draftId')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const transaction = db.transaction(['drafts', 'draft-bytes', 'image-assets'], 'readwrite')
  for (const { id, name, images } of drafts) {
    const overlays: unknown[] = [{ id: 't', pageId: 'p', x: 1, y: 1, text: 'Alter Text Heidestraße', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }]
    if (images) overlays.push({ kind: 'image', id: 'i', pageId: 'p', x: 0, y: 0, width: 1, height: 1, imageAssetKey: [id, 'i'] })
    transaction.objectStore('drafts').put({ id, name, createdAt: 1, updatedAt: 5, sizeBytes: PDF.length, overlays })
    transaction.objectStore('draft-bytes').put(PDF.slice().buffer, id)
    if (images) transaction.objectStore('image-assets').put({ key: [id, 'i'], draftId: id, dataUrl: 'data:image/png;base64,ALTESBILD' })
  }
  await new Promise(resolve => { transaction.oncomplete = resolve })
  db.close()
  const signatureDb = await new Promise<IDBDatabase>(resolve => {
    const request = indexedDB.open(LEGACY_SIGNATURE_DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('signature')
    request.onsuccess = () => resolve(request.result)
  })
  const write = signatureDb.transaction('signature', 'readwrite')
  write.objectStore('signature').put(SIGNATURE, 'saved')
  await new Promise(resolve => { write.oncomplete = resolve })
  signatureDb.close()
}

let local: Map<string, string>, ports: LegacyPorts
beforeEach(() => {
  local = new Map([[LEGACY_STAMPS_KEY, STAMPS], ['pdf-editor.locale', 'de']])
  ports = { factory: indexedDB, storage: mapStorage(local) }
})
afterEach(async () => {
  await closeTestVaults()
  await deleteDatabase(LEGACY_DRAFTS_DB)
  await deleteDatabase(LEGACY_SIGNATURE_DB)
})

test('nothing old: nothing to say, and checking creates no database', async () => {
  local.clear()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  expect(leftovers.state).toEqual({ kind: 'none' })
  expect((await indexedDB.databases()).map(db => db.name)).not.toContain(LEGACY_DRAFTS_DB)
})

test('old plaintext is named, and nothing is deleted without being asked', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  expect(leftovers.state).toEqual({ kind: 'present', failed: [], leftover: { drafts: [{ id: 'a', name: 'Rechnung.pdf' }], signature: true, stamps: 1 } })
  await new LeftoverSession(ports).check()
  expect(await plaintextFound(['Rechnung.pdf', '0.987654'], local)).toEqual(['Rechnung.pdf', '0.987654'])
})

test('migration encrypts every entry, reads it back, and only then removes the plaintext', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf', images: true }, { id: 'b', name: 'Mietvertrag.pdf' }])
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(leftovers.state).toEqual({ kind: 'none' })
  expect((await listDrafts(vault)).map(d => d.name).sort()).toEqual(['Mietvertrag.pdf', 'Rechnung.pdf'])
  const a = (await loadDraft(vault, 'a'))!
  expect(new Uint8Array(a.pdfBytes)).toEqual(PDF)
  expect(a.updatedAt).toBe(5)
  expect(a.overlays).toMatchObject([{ text: 'Alter Text Heidestraße' }, { dataUrl: 'data:image/png;base64,ALTESBILD' }])
  expect(await readItem(vault, 'signature')).toBe(SIGNATURE)
  expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual(JSON.parse(STAMPS))
  expect(await plaintextFound(['Rechnung.pdf', 'Mietvertrag', 'Heidestraße', 'ALTESBILD', '0.987654', 'Geprüft', PDF.slice(0, 16)], local)).toEqual([])
  expect(local.get('pdf-editor.locale')).toBe('de')
})

test('an entry that cannot be moved stays as it was and is named; the others move', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf', images: true }, { id: 'b', name: 'Mietvertrag.pdf' }])
  // The picture of „Rechnung“ is gone: that draft cannot be read whole.
  const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open(LEGACY_DRAFTS_DB); r.onsuccess = () => resolve(r.result) })
  const t = db.transaction('image-assets', 'readwrite'); t.objectStore('image-assets').clear()
  await new Promise(resolve => { t.oncomplete = resolve }); db.close()
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['Rechnung.pdf'], leftover: { drafts: [{ id: 'a' }], signature: false, stamps: 0 } })
  expect((await listDrafts(vault)).map(d => d.name)).toEqual(['Mietvertrag.pdf'])
  expect(await loadDraft(vault, 'a')).toBeNull()
})

test('„Unverschlüsselt Gespeichertes löschen“ removes all plaintext and leaves settings', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  expect(await leftovers.deleteAll()).toBe(true)
  expect(leftovers.state).toEqual({ kind: 'none' })
  expect(await plaintextFound(['Rechnung.pdf', '0.987654', 'Geprüft'], local)).toEqual([])
  expect(local.get('pdf-editor.locale')).toBe('de')
})

test('drafts from before page identity (version 3) are named but not moved', async () => {
  await new Promise<void>(resolve => {
    const request = indexedDB.open(LEGACY_DRAFTS_DB, 3)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('drafts', { keyPath: 'id' }).transaction.objectStore('drafts').put({ id: 'old', name: 'Uralt.pdf', overlays: [] })
      request.result.createObjectStore('draft-bytes')
      request.result.createObjectStore('image-assets', { keyPath: 'key' }).createIndex('draftId', 'draftId')
    }
    request.onsuccess = () => { request.result.close(); resolve() }
  })
  local.clear()
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['Uralt.pdf'] })
  expect(await listDrafts(vault)).toEqual([])
  expect(await leftovers.deleteAll()).toBe(true)
  expect(leftovers.state).toEqual({ kind: 'none' })
})

test('a signature already in the vault is not overwritten by the old one; the old one stays and is named (Review E)', async () => {
  await writeOldData([])
  const vault = await openTestVault()
  const newer = '{"v":1,"ink":{"kind":"strokes","strokes":[[{"x":0.123456,"y":0.5}]]}}'
  await writeItem(vault, 'signature', newer)
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(await readItem(vault, 'signature')).toBe(newer)
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['signature'], leftover: { signature: true } })
  expect(await plaintextFound(['0.987654'], local)).toEqual(['0.987654'])
})

test('the same signature already in the vault (a move that stopped after writing): the plaintext goes (Review E)', async () => {
  await writeOldData([])
  const vault = await openTestVault()
  await writeItem(vault, 'signature', SIGNATURE)
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(await readItem(vault, 'signature')).toBe(SIGNATURE)
  expect(leftovers.state).toEqual({ kind: 'none' })
})

/** The plaintext draft as the old version stored it, for an old tab that saves it again. */
const oldDraft = (id: string, name: string, text: string, updatedAt: number) => ({
  id, name, createdAt: 1, updatedAt, sizeBytes: PDF.length,
  overlays: [{ id: 't', pageId: 'p', x: 1, y: 1, text, font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }],
})
const openOld = (name: string) => new Promise<IDBDatabase>(resolve => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result) })

/** The legacy ports, but `before` runs (once, synchronously) right before the `nth` open or delete of database `name`. */
function portsWithOldTab(name: string, nth: number, before: () => void): LegacyPorts {
  let count = 0
  const touch = () => { if (++count === nth) before() }
  const factory = new Proxy(indexedDB, {
    get(target, key) {
      if (key === 'open') return (db: string, version?: number) => { if (db === name) touch(); return target.open(db, version) }
      if (key === 'deleteDatabase') return (db: string) => { if (db === name) touch(); return target.deleteDatabase(db) }
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  return { factory, storage: mapStorage(local) }
}

test('a move that stopped before the plaintext went never overwrites the draft edited in the vault since (Review Codex 2)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const vault = await openTestVault()
  // The earlier move saved the draft, then stopped; the person edited it in the vault afterwards.
  const first = new LeftoverSession(ports)
  await first.check()
  await saveDraft(vault, (await readLegacyDraft(ports, 'a'))!.record)
  const edited = (await loadDraft(vault, 'a'))!
  await saveDraft(vault, { ...edited, overlays: [{ ...edited.overlays[0], text: 'Neu im Tresor' } as never], updatedAt: 99 })
  await first.encrypt(vault)
  expect(first.state).toEqual({ kind: 'none' })
  expect((await loadDraft(vault, 'a'))!.overlays).toMatchObject([{ text: 'Neu im Tresor' }])
  const drafts = await listDrafts(vault)
  expect(drafts.map(d => d.name)).toEqual(['Rechnung.pdf', 'Rechnung.pdf'])
  const copy = drafts.find(d => d.id !== 'a')!
  expect((await loadDraft(vault, copy.id))!.overlays).toMatchObject([{ text: 'Alter Text Heidestraße' }])
})

test('the same draft already in the vault (a move that stopped after saving): the plaintext goes, no second copy (Review Codex 2)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf', images: true }])
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf', images: true }])
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(leftovers.state).toEqual({ kind: 'none' })
  expect((await listDrafts(vault)).map(d => d.id)).toEqual(['a'])
})

test('an old tab saving the plaintext draft while it moves: its new version is not deleted, it moves next time (Review Codex 3)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const oldTab = await openOld(LEGACY_DRAFTS_DB)
  oldTab.onversionchange = () => oldTab.close()
  const vault = await openTestVault()
  // Opened to check, to read, then to delete: the old tab saves just before the third.
  const racing = portsWithOldTab(LEGACY_DRAFTS_DB, 3, () => {
    oldTab.transaction('drafts', 'readwrite').objectStore('drafts').put(oldDraft('a', 'Rechnung.pdf', 'Später getippt', 9))
  })
  const leftovers = new LeftoverSession(racing)
  await leftovers.check()
  await leftovers.encrypt(vault)
  oldTab.close()
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['Rechnung.pdf'], leftover: { drafts: [{ id: 'a' }] } })
  await leftovers.encrypt(vault)
  expect(leftovers.state).toEqual({ kind: 'none' })
  const texts = await Promise.all((await listDrafts(vault)).map(async d => (await loadDraft(vault, d.id))!.overlays[0]))
  expect(texts.map(o => (o as { text: string }).text).sort()).toEqual(['Alter Text Heidestraße', 'Später getippt'])
})

test('an old tab remembering another signature while it moves: that one is not deleted (Review Codex 3)', async () => {
  await writeOldData([])
  const oldTab = await openOld(LEGACY_SIGNATURE_DB)
  oldTab.onversionchange = () => oldTab.close()
  const vault = await openTestVault()
  const later = '{"v":1,"ink":{"kind":"strokes","strokes":[[{"x":0.555555,"y":0.5}]]}}'
  const racing = portsWithOldTab(LEGACY_SIGNATURE_DB, 3, () => {
    oldTab.transaction('signature', 'readwrite').objectStore('signature').put(later, 'saved')
  })
  const leftovers = new LeftoverSession(racing)
  await leftovers.check()
  await leftovers.encrypt(vault)
  oldTab.close()
  expect(await plaintextFound(['0.555555'], local)).toEqual(['0.555555'])
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['signature'], leftover: { signature: true } })
})

test('own stamps changed in an old tab while they move stay until the next move (Review Codex 3)', async () => {
  await writeOldData([])
  const vault = await openTestVault()
  const changed = '[{"text":"Erledigt E. Musterfrau","color":"#000000","dated":true}]'
  let reads = 0
  const storage = {
    getItem: (key: string) => {
      const value = local.get(key) ?? null
      if (key === LEGACY_STAMPS_KEY && ++reads === 2) local.set(key, changed)
      return value
    },
    removeItem: (key: string) => { local.delete(key) },
  }
  const leftovers = new LeftoverSession({ factory: indexedDB, storage })
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(local.get(LEGACY_STAMPS_KEY)).toBe(changed)
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['stamps'] })
  await leftovers.encrypt(vault)
  expect(leftovers.state).toEqual({ kind: 'none' })
  expect(JSON.parse((await readItem(vault, 'stamps'))!).map((s: { text: string }) => s.text).sort()).toEqual(['Erledigt E. Musterfrau', 'Geprüft J. Mustermann'])
})

test('stamps another tab saves into the vault while the old ones move are kept, not overwritten (Review Codex 7)', async () => {
  await writeOldData([])
  await deleteDatabase(LEGACY_SIGNATURE_DB)
  const vault = await openTestVault()
  const theirs = '[{"text":"Aus dem anderen Tab","color":"#000000","dated":false}]'
  const sealed = await sealText(vault.key, `${vault.id}/items/stamps`, theirs)
  let fired = false
  const db = new Proxy(vault.db, {
    get(target, key) {
      if (key === 'transaction') return (stores: string | string[], mode?: IDBTransactionMode) => {
        if (!fired && mode === 'readwrite' && [stores].flat().includes('items')) {
          fired = true
          target.transaction('items', 'readwrite').objectStore('items').put(sealed, 'stamps')
        }
        return target.transaction(stores, mode)
      }
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt({ ...vault, db })
  expect(leftovers.state).toEqual({ kind: 'none' })
  expect(JSON.parse((await readItem(vault, 'stamps'))!).map((s: { text: string }) => s.text).sort()).toEqual(['Aus dem anderen Tab', 'Geprüft J. Mustermann'])
})

test('a move stopped again and again after keeping the old version beside the vault one makes that copy only once (Review Codex r2 9)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const vault = await openTestVault()
  await saveDraft(vault, (await readLegacyDraft(ports, 'a'))!.record)
  const edited = (await loadDraft(vault, 'a'))!
  await saveDraft(vault, { ...edited, overlays: [{ ...edited.overlays[0], text: 'Neu im Tresor' } as never], updatedAt: 99 })
  // Opened to check, to read, then to delete: the third open fails, as if the tab closed right before deleting.
  for (let run = 0; run < 2; run++) {
    const stopping = portsWithOldTab(LEGACY_DRAFTS_DB, 3, () => { throw new Error('tab closed') })
    const leftovers = new LeftoverSession(stopping)
    await leftovers.check()
    await leftovers.encrypt(vault)
    expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['Rechnung.pdf'] })
  }
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(leftovers.state).toEqual({ kind: 'none' })
  expect((await listDrafts(vault)).length).toBe(2)
})

test('old stamps that would not fit beside the vault ones stay where they are and are named (Review Codex r3 1)', async () => {
  await writeOldData([])
  await deleteDatabase(LEGACY_SIGNATURE_DB)
  const vault = await openTestVault()
  const full = Array.from({ length: 20 }, (_, index) => ({ id: `s${index}`, text: `Stempel ${index}`, color: '#333333', dated: false }))
  await writeItem(vault, 'stamps', JSON.stringify(full))
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['stamps'] })
  expect(local.get(LEGACY_STAMPS_KEY)).toBe(STAMPS)
  expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual(full)
})

test('two tabs moving at the same time keep the old version beside the vault one only once (Review Codex r3 5)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const vault = await openTestVault()
  await saveDraft(vault, (await readLegacyDraft(ports, 'a'))!.record)
  const edited = (await loadDraft(vault, 'a'))!
  await saveDraft(vault, { ...edited, overlays: [{ ...edited.overlays[0], text: 'Neu im Tresor' } as never], updatedAt: 99 })
  // One lock for both tabs, as the browser's Web Locks give it.
  let queue = Promise.resolve()
  const exclusive = <T,>(work: () => Promise<T>): Promise<T> => {
    const turn = queue.then(work)
    queue = turn.then(() => undefined, () => undefined)
    return turn
  }
  const tabs = [new LeftoverSession({ ...ports, exclusive }), new LeftoverSession({ ...ports, exclusive })]
  await Promise.all(tabs.map(tab => tab.check()))
  await Promise.all(tabs.map(tab => tab.encrypt(vault)))
  expect((await listDrafts(vault)).length).toBe(2)
})

test('a draft whose PDF bytes are gone is named as not moved, not skipped in silence (Gemini review 14)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }, { id: 'b', name: 'Mietvertrag.pdf' }])
  const db = await openOld(LEGACY_DRAFTS_DB)
  const t = db.transaction('draft-bytes', 'readwrite'); t.objectStore('draft-bytes').delete('a')
  await new Promise(resolve => { t.oncomplete = resolve }); db.close()
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: ['Rechnung.pdf'], leftover: { drafts: [{ id: 'a' }] } })
  expect((await listDrafts(vault)).map(d => d.name)).toEqual(['Mietvertrag.pdf'])
})

test('an old tab keeps its connection while the drafts move: what it saves afterwards is not deleted later (Codex review 2)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const oldTab = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open(LEGACY_DRAFTS_DB); r.onsuccess = () => resolve(r.result) })
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  await leftovers.encrypt(vault)
  const save = oldTab.transaction(['drafts', 'draft-bytes'], 'readwrite')
  save.objectStore('drafts').put({ id: 'later', name: 'Später.pdf', createdAt: 1, updatedAt: 9, sizeBytes: PDF.length, overlays: [] })
  save.objectStore('draft-bytes').put(PDF.slice().buffer, 'later')
  await new Promise(resolve => { save.oncomplete = resolve })
  oldTab.close()
  await new Promise(resolve => setTimeout(resolve, 20))
  await leftovers.check()
  expect(leftovers.state).toMatchObject({ kind: 'present', leftover: { drafts: [{ id: 'later', name: 'Später.pdf' }] } })
})

test('stamps another tab moved already are not written again, and nothing is named (Gemini review 8)', async () => {
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  local.delete(LEGACY_STAMPS_KEY)
  await leftovers.encrypt(vault)
  expect(await readItem(vault, 'stamps')).toBeNull()
  expect(leftovers.state).toEqual({ kind: 'none' })
})

test('deleting the old data waits for a move running in another tab (Gemini review 8)', async () => {
  const order: string[] = []
  let queue = Promise.resolve()
  const exclusive = <T,>(work: () => Promise<T>) => { const run = queue.then(async () => { order.push('start'); try { return await work() } finally { order.push('end') } }); queue = run.then(() => undefined, () => undefined); return run }
  const deleting = new LeftoverSession({ ...ports, exclusive })
  await deleting.check()
  expect(await deleting.deleteAll()).toBe(true)
  expect(order).toEqual(['start', 'end'])
})

test('old stamps that cannot be read are named, stay until deleted on request, and are never moved half (Codex review 6)', async () => {
  local.set(LEGACY_STAMPS_KEY, '[{"text":"Geprüft J. Mustermann"')
  const vault = await openTestVault()
  const leftovers = new LeftoverSession(ports)
  await leftovers.check()
  expect(leftovers.state).toMatchObject({ kind: 'present', leftover: { stamps: 1 } })
  await leftovers.encrypt(vault)
  expect(leftovers.state).toMatchObject({ kind: 'present', failed: expect.arrayContaining(['stamps']), leftover: { stamps: 1 } })
  expect(local.get(LEGACY_STAMPS_KEY)).toContain('Mustermann')
  expect(await leftovers.deleteAll()).toBe(true)
  expect(local.has(LEGACY_STAMPS_KEY)).toBe(false)
})

test('a transaction aborted without an error (a phone suspending the tab) ends the read instead of holding the move forever (Gemini 6)', async () => {
  await writeOldData([{ id: 'a', name: 'Rechnung.pdf' }])
  const getAll = IDBObjectStore.prototype.getAll
  vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['getAll']>) {
    const request = getAll.apply(this, args)
    request.addEventListener('success', () => this.transaction.abort())
    return request
  })
  try {
    const outcome = await Promise.race([findLeftovers(ports).then(() => 'read', () => 'failed'), new Promise(resolve => setTimeout(() => resolve('hangs'), 1000))])
    expect(outcome).toBe('failed')
  } finally { vi.restoreAllMocks() }
})
