import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { listDrafts, loadDraft } from '../../../src/core/persistence/drafts'
import { readItem, writeItem } from '../../../src/core/vault/items'
import { LeftoverSession } from '../../../src/core/vault/leftovers'
import { LEGACY_DRAFTS_DB, LEGACY_SIGNATURE_DB, LEGACY_STAMPS_KEY, type LegacyPorts } from '../../../src/core/vault/legacy'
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
  expect((await indexedDB.databases()).map(db => db.name)).not.toContain(LEGACY_DRAFTS_DB)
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
