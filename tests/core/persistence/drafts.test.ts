import 'fake-indexeddb/auto'
import { afterEach, expect, test } from 'vitest'
import {
  deleteDraft,
  DRAFT_SIZE_WARN_BYTES,
  listDrafts,
  loadDraft,
  readDraftList,
  saveDraft,
} from '../../../src/core/persistence/drafts'
import { copyEditorState, type EditorState, type Textbox } from '../../../src/core/model'
import { redactionCheck } from '../../../src/core/redactionImpact'
import { openDraftDb } from '../vault/testVault'
import type { VaultHandle } from '../../../src/core/vault/vaultDb'

function sampleOverlays(): Textbox[] {
  return [
    { id: 'a', pageId: 'p0', x: 50, y: 700, text: 'Hallo', font: 'helvetica', fontSize: 14, bold: false, italic: false, underline: false },
    { id: 'b', pageId: 'p1', x: 100, y: 400, text: '✓', font: 'zapfdingbats', fontSize: 20, bold: false, italic: false, underline: false },
  ]
}

// fake-indexeddb keeps databases across tests in one file: close every
// handle first, otherwise deleteDatabase blocks forever.
type TestDb = VaultHandle & { close(): void }
const openDbs: TestDb[] = []

async function openDb(): Promise<TestDb> {
  const db = await openDraftDb()
  openDbs.push(db)
  return db
}

afterEach(async () => {
  for (const db of openDbs) db.close()
  openDbs.length = 0
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('pdf-editor-vault')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => resolve()
  })
})

function sampleDraft(id: string) {
  return {
    id,
    name: `formular-${id}.pdf`,
    createdAt: 1000,
    pdfBytes: new TextEncoder().encode(`%PDF-fake-${id}`).buffer as ArrayBuffer,
    overlays: sampleOverlays(),
  }
}

/** Required: a new state field fails to compile here until the test covers it. */
function fullState(): Required<EditorState> {
  return {
    redactionApplied: true,
    redactions: [{ id: 'mark', pageId: 'p', x: 1, y: 2, width: 3, height: 4, fill: 'black' }] as Required<EditorState>['redactions'],
    formValues: { field: 'Wert' },
    pages: [{ id: 'p', name: 'Seite', sourceId: 'extra', sourceIndex: 0, box: { x: 0, y: 0, width: 10, height: 20 }, unit: 1, rotation: 0, ocr: [{ text: 'Wort', x: 1, y: 2, dx: 3, dy: 0, height: 4 }] }] as Required<EditorState>['pages'],
    pageSources: [{ id: 'extra', bytes: new TextEncoder().encode('%PDF-extra').buffer as ArrayBuffer }],
    overlays: sampleOverlays(),
    metadata: { fields: { author: null }, removeTechnical: true },
  }
}

test('the whole editing state survives a copy, a draft and a restore', async () => {
  const state = fullState(), db = await openDb()
  expect(copyEditorState(state)).toEqual(state)
  await saveDraft(db, { id: 'full', name: 'a.pdf', createdAt: 1, pdfBytes: new ArrayBuffer(1), ...copyEditorState(state) })
  const store = new EditorStore()
  store.restore((await loadDraft(db, 'full'))!)
  expect(store.state).toEqual(state)
})

test('a copied state shares nothing that can be edited', () => {
  const state = fullState(), copy = copyEditorState(state)
  copy.overlays[0].x = 999
  copy.pages[0].rotation = 90
  copy.metadata!.fields.title = 'Neu'
  expect(state).toEqual(fullState())
})

test('a saved draft round-trips with pdf bytes and overlays intact', async () => {
  const db = await openDb()
  await saveDraft(db, sampleDraft('one'))

  const loaded = await loadDraft(db, 'one')
  expect(loaded).not.toBeNull()
  expect(loaded!.name).toBe('formular-one.pdf')
  expect(new TextDecoder().decode(loaded!.pdfBytes)).toBe('%PDF-fake-one')
  expect(loaded!.overlays).toEqual(sampleOverlays())
  expect(loaded!.createdAt).toBe(1000)
  expect(loaded!.updatedAt).toBeGreaterThan(0)
})

test('saving the same draft again updates it in place and refreshes updatedAt', async () => {
  const db = await openDb()
  await saveDraft(db, sampleDraft('one'))
  const first = (await loadDraft(db, 'one'))!.updatedAt

  await new Promise((r) => setTimeout(r, 5))
  const updated = { ...sampleDraft('one'), overlays: [] }
  await saveDraft(db, updated)

  const list = await listDrafts(db)
  expect(list).toHaveLength(1)
  const reloaded = (await loadDraft(db, 'one'))!
  expect(reloaded.overlays).toEqual([])
  expect(reloaded.updatedAt).toBeGreaterThanOrEqual(first)
  expect(reloaded.createdAt).toBe(1000)
})

test('saving an existing draft does not rewrite its immutable PDF bytes', async () => {
  const db = await openDb()
  const originalPut = IDBObjectStore.prototype.put
  let byteWrites = 0
  IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
    if (this.name === 'draft-bytes') byteWrites += 1
    return originalPut.call(this, value, key)
  }

  try {
    await saveDraft(db, sampleDraft('one'))
    expect(byteWrites).toBe(1)
    await saveDraft(db, { ...sampleDraft('one'), overlays: [] })
    expect(byteWrites).toBe(1)
  } finally {
    IDBObjectStore.prototype.put = originalPut
  }

  const loaded = await loadDraft(db, 'one')
  expect(loaded).not.toBeNull()
  expect(new TextDecoder().decode(loaded!.pdfBytes)).toBe('%PDF-fake-one')
  expect(loaded!.overlays).toEqual([])
})

test('listDrafts summarizes multiple drafts newest first, without loading bytes', async () => {
  const db = await openDb()
  await saveDraft(db, sampleDraft('a'))
  await new Promise((r) => setTimeout(r, 5))
  await saveDraft(db, sampleDraft('b'))

  const list = await listDrafts(db)
  expect(list.map((d) => d.id)).toEqual(['b', 'a'])
  expect(list[0].name).toBe('formular-b.pdf')
  expect(list[0].sizeBytes).toBeGreaterThan(0)
  expect(list[0].overlayCount).toBe(2)
  expect(list[0].createdAt).toBe(1000)
  expect(list[0].pageCount).toBeUndefined()
  expect('pdfBytes' in list[0]).toBe(false)
})

test('listDrafts names the page count from the stored page list', async () => {
  const db = await openDb()
  await saveDraft(db, { ...sampleDraft('pages'), pages: fullState().pages })
  expect((await listDrafts(db))[0].pageCount).toBe(fullState().pages.length)
})

test('loadDraft returns null and deleteDraft removes for unknown ids', async () => {
  const db = await openDb()
  await saveDraft(db, sampleDraft('a'))
  await deleteDraft(db, 'a')
  expect(await loadDraft(db, 'a')).toBeNull()
  expect(await listDrafts(db)).toHaveLength(0)
  expect(await loadDraft(db, 'never-existed')).toBeNull()
})

test('the size warning threshold is 50 MB', () => {
  expect(DRAFT_SIZE_WARN_BYTES).toBe(50 * 1024 * 1024)
})

import type { ImageOverlay } from '../../../src/core/model'
import { PNG_DATA_URL } from '../../imageFixtures.js'
const image: ImageOverlay = { kind: 'image', id: 'image', pageId: 'p1', x: 40, y: 50, width: 120, height: 60,
  lockAspectRatio: true, name: 'logo.png', pixelWidth: 120, pixelHeight: 60, dataUrl: PNG_DATA_URL }

test('image source is stored outside draft listing metadata and restored after reopening', async () => {
  const db = await openDb()
  await saveDraft(db, { ...sampleDraft('images'), overlays: [image] })
  const transaction = db.db.transaction('drafts', 'readonly')
  const request = transaction.objectStore('drafts').get('images')
  await new Promise<void>((resolve) => { transaction.oncomplete = () => resolve() })
  expect(JSON.stringify(request.result)).not.toContain(PNG_DATA_URL)
  db.close()
  const reopened = await openDb()
  expect((await loadDraft(reopened, 'images'))!.overlays).toEqual([image])
  expect(await listDrafts(reopened)).toHaveLength(1)
  await saveDraft(reopened, { ...sampleDraft('images'), overlays: [{ ...image, x: 200 }] })
  expect((await loadDraft(reopened, 'images'))!.overlays[0]).toEqual({ ...image, x: 200 })
})

test('deleting one draft deletes only its image assets; missing assets fail rather than losing images', async () => {
  const db = await openDb()
  await saveDraft(db, { ...sampleDraft('one'), overlays: [image] })
  await saveDraft(db, { ...sampleDraft('two'), overlays: [image] })
  await deleteDraft(db, 'one')
  expect((await loadDraft(db, 'two'))!.overlays).toEqual([image])
  const tx = db.db.transaction('image-assets', 'readwrite')
  const request = tx.objectStore('image-assets').getAll()
  await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
  // Nothing of the deleted draft stays: its picture and its number go; „two“ keeps its picture and its number.
  expect(request.result.map(asset => asset.draftId)).toEqual(['two', 'two'])
  expect(request.result.filter(asset => !asset.key[1].startsWith('#'))).toHaveLength(1)
  const remove = db.db.transaction('image-assets', 'readwrite')
  remove.objectStore('image-assets').clear()
  await new Promise<void>((resolve) => { remove.oncomplete = () => resolve() })
  await expect(loadDraft(db, 'two')).rejects.toThrow('Bilddaten')
})

test('arbitrary image angles survive draft save, reopen and geometry edits', async () => {
  const db = await openDb()
  const rotated = { ...image, rotation: 37.5 }
  await saveDraft(db, { ...sampleDraft('angle'), overlays: [rotated] })
  db.close()
  const reopened = await openDb()
  expect((await loadDraft(reopened, 'angle'))!.overlays).toEqual([rotated])
  await saveDraft(reopened, { ...sampleDraft('angle'), overlays: [{ ...rotated, rotation: 270, x: 150 }] })
  expect((await loadDraft(reopened, 'angle'))!.overlays).toEqual([{ ...rotated, rotation: 270, x: 150 }])
})

/** The keys of overlay pictures; a draft's number and first-page picture lie beside them under names starting with „#“. */
async function imageAssetKeys({ db }: VaultHandle): Promise<IDBValidKey[]> {
  const tx = db.transaction('image-assets', 'readonly')
  const request = tx.objectStore('image-assets').getAllKeys()
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve((request.result as string[][]).filter(key => !key[1].startsWith('#')))
    tx.onerror = () => reject(tx.error)
  })
}

test('autosave prunes deleted image assets only in this draft, retaining referenced and other-draft assets', async () => {
  const db = await openDb()
  const keep = { ...image, id: 'keep' }
  await saveDraft(db, { ...sampleDraft('one'), overlays: [image, keep] })
  await saveDraft(db, { ...sampleDraft('two'), overlays: [image] })
  await saveDraft(db, { ...sampleDraft('one'), overlays: [keep] })
  expect(await imageAssetKeys(db)).toEqual([['one', 'keep'], ['two', 'image']])
  expect((await loadDraft(db, 'one'))!.overlays).toEqual([keep])
  expect((await loadDraft(db, 'two'))!.overlays).toEqual([image])
})

import { EditorStore } from '../../../src/core/editorStore'
import { removeOverlay } from '../../../src/core/commands'
test('undo after a persisted deletion rewrites the pruned source and restores exact image geometry', async () => {
  const db = await openDb(), store = new EditorStore()
  const original = { ...image, rotation: 37.5 }
  store.restore({ overlays: [original] })
  await saveDraft(db, { ...sampleDraft('undo'), overlays: store.state.overlays })
  store.dispatch(removeOverlay(original))
  await saveDraft(db, { ...sampleDraft('undo'), overlays: store.state.overlays })
  expect(await imageAssetKeys(db)).toEqual([])
  store.undo()
  await saveDraft(db, { ...sampleDraft('undo'), overlays: store.state.overlays })
  expect(await imageAssetKeys(db)).toEqual([['undo', 'image']])
  db.close()
  expect((await loadDraft(await openDb(), 'undo'))!.overlays).toEqual([original])
})

test('repeated add/delete/save cycles cannot accumulate orphaned image asset rows', async () => {
  const db = await openDb()
  for (let n = 0; n < 8; n++) {
    await saveDraft(db, { ...sampleDraft('cycles'), overlays: [{ ...image, id: `image-${n}` }] })
    expect(await imageAssetKeys(db)).toHaveLength(1)
    await saveDraft(db, { ...sampleDraft('cycles'), overlays: [] })
    expect(await imageAssetKeys(db)).toEqual([])
  }
  expect((await loadDraft(db, 'cycles'))!.overlays).toEqual([])
})

test('shape drafts retain styles, rotation and independent normalized marker samples', async () => {
  const { createShape } = await import('../../../src/core/shapes')
  const marker = createShape('marker',[{x:40,y:50},{x:80,y:90}],'p0',{fill:null,strokeColor:'#ffe34d',strokeWidth:24},'marker')!
  marker.rotation=37.5
  const shape = createShape('ellipse',[{x:100,y:100},{x:200,y:250}],'p1',{fill:'#ffffff',strokeColor:null,strokeWidth:3},'ellipse')!
  const db=await openDb(); const expected=structuredClone([marker,shape])
  await saveDraft(db,{...sampleDraft('shapes'),overlays:[marker,shape]})
  marker.markerPoints![0].x=.9
  const loaded=await loadDraft(db,'shapes'); expect(loaded!.overlays).toEqual(expected)
})

test('page order, crop, rotation and inserted PDF sources survive saving and reopening',async()=>{
 const db=await openDb()
 const original=sampleDraft('pages')
 const page={id:'page',name:'Anlage',sourceId:'extra',sourceIndex:0,box:{x:10,y:20,width:100,height:150},unit:2,rotation:90}
 await saveDraft(db,{...original,pages:[page],pageSources:[{id:'extra',bytes:new Uint8Array([1,2,3]).buffer}]})
 const loaded=await loadDraft(db,'pages')
 expect(loaded!.pages).toEqual([page])
 expect(loaded!.pageSources).toEqual([{id:'extra',bytes:new Uint8Array([1,2,3]).buffer}])
 // Metadata updates cannot replace immutable source bytes.
 await saveDraft(db,{...original,pages:[{...page,rotation:180}],pageSources:[{id:'extra',bytes:new Uint8Array([9]).buffer}]})
 expect((await loadDraft(db,'pages'))!.pageSources![0].bytes).toEqual(new Uint8Array([1,2,3]).buffer)
 await deleteDraft(db,'pages');expect(await loadDraft(db,'pages')).toBeNull()
})

test('the source corrected pages stem from survives saving, even when no page shows it any more (T38)', async () => {
  const db = await openDb(), bytes = (n: number) => new Uint8Array([n]).buffer as ArrayBuffer
  const page = (id: string, index: number, sourceId: string) => ({ id, name: id, sourceId, sourceIndex: index, box: { x: 0, y: 0, width: 10, height: 20 }, unit: 1, rotation: 0, revisionOf: 'inserted' })
  const pages = [page('one', 0, 'rev-1'), page('two', 1, 'rev-2')]
  const pageSources = [{ id: 'inserted', bytes: bytes(1) }, { id: 'rev-1', bytes: bytes(2) }, { id: 'rev-2', bytes: bytes(3) }, { id: 'unused', bytes: bytes(4) }]
  await saveDraft(db, { ...sampleDraft('origin'), pages, pageSources })
  const loaded = await loadDraft(db, 'origin')
  expect(loaded!.pageSources!.map(source => source.id).sort()).toEqual(['inserted', 'rev-1', 'rev-2'])
  expect(loaded!.pages).toEqual(pages)
})

test('stores native form values and overlays together and reads older drafts without form values', async () => {
  const db = await openDb(), draft = sampleDraft('native-form')
  const values = { '["original","name"]': 'Grace', '["original","agree"]': true, '["original","choice"]': ['Two', 'Three'] }
  await saveDraft(db, { ...draft, formValues: values })
  const loaded = await loadDraft(db, draft.id)
  expect(loaded?.formValues).toEqual(values); expect(loaded?.overlays).toEqual(draft.overlays)
  await saveDraft(db, sampleDraft('old-format')); expect((await loadDraft(db, 'old-format'))?.formValues).toBeUndefined()
})

test('drafts restore pending redaction geometry without treating it as an exported overlay',async()=>{
 const db=await openDb(),draft=sampleDraft('pending-redaction'),redactions=[{id:'r',pageId:'p',x:10,y:20,width:30,height:40,fill:'white' as const}]
 await saveDraft(db,{...draft,redactions})
 expect((await loadDraft(db,draft.id))?.redactions).toEqual(redactions)
})

test('secure export mode survives saving even after all rasterized pages were deleted',async()=>{
 const db=await openDb(),draft=sampleDraft('applied-redaction')
 await saveDraft(db,{...draft,redactionApplied:true,pages:[],pageSources:[],redactions:[]})
 expect((await loadDraft(db,draft.id))?.redactionApplied).toBe(true)
 await saveDraft(db,{...draft,redactionApplied:undefined})
 expect((await loadDraft(db,draft.id))?.redactionApplied).toBeUndefined()
})

test('an older draft without the cut count loads, and its redacted pages count as „not known“ (T26.14)', async () => {
  const db = await openDb()
  const page = (id: string, extra: object) => ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 10, height: 20 }, unit: 1, rotation: 0, ...extra })
  // Shapes older versions or a damaged record may hold: no count, null, text, a fraction, a count on an unredacted page.
  const pages = [page('none', { redacted: true }), page('null', { redacted: true, cut: null }), page('text', { redacted: true, cut: '2' }),
    page('half', { redacted: true, cut: 1.5 }), page('below', { redacted: true, cut: -1 }), page('plain', { cut: 3 }), page('known', { redacted: true, cut: 2 })]
  await saveDraft(db, { ...sampleDraft('old'), pages: pages as unknown as EditorState['pages'] })
  const loaded = (await loadDraft(db, 'old'))!
  expect(loaded.pages!.map(item => item.cut)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, 2])
  expect(loaded.pages!.every(item => item.id !== 'plain' || !('cut' in item))).toBe(true)
  expect(redactionCheck(loaded.pages!)).toEqual({ pages: 6, cut: [{ pageIndex: 6, areas: 2 }], unknown: [0, 1, 2, 3, 4] })
})

test('a cut count that is not a number never reads as „nothing cut“', () => {
  const page = { id: 'p', name: 'p', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 10, height: 20 }, unit: 1, rotation: 0, redacted: true }
  expect(redactionCheck([{ ...page, cut: null as unknown as number }])).toEqual({ pages: 1, cut: [], unknown: [0] })
})

test('a draft another tab deletes while it is being saved comes back whole, never as a name without its PDF (Review F)', async () => {
  const db = await openDb()
  await saveDraft(db, { ...sampleDraft('one'), overlays: [...sampleOverlays(), image], pages: fullState().pages, pageSources: fullState().pageSources })
  // Another tab deletes the draft right after this save looked at what is already stored.
  let deleting: Promise<void> | null = null
  const racing: VaultHandle = { ...db, db: new Proxy(db.db, {
    get(target, property) {
      if (property !== 'transaction') return Reflect.get(target, property, target)
      return (stores: string | string[], mode?: IDBTransactionMode) => {
        const transaction = target.transaction(stores, mode)
        if (!deleting && mode !== 'readwrite') deleting = deleteDraft(db, 'one')
        return transaction
      }
    },
  }) }
  await saveDraft(racing, { ...sampleDraft('one'), overlays: [...sampleOverlays(), image], pages: fullState().pages, pageSources: fullState().pageSources })
  await deleting
  const loaded = (await loadDraft(db, 'one'))!
  expect(new TextDecoder().decode(loaded.pdfBytes)).toBe('%PDF-fake-one')
  expect(loaded.pageSources).toHaveLength(1)
  expect(loaded.overlays).toHaveLength(3)
})

test('a stored draft whose PDF bytes are gone does not open as an empty file (Review F)', async () => {
  const db = await openDb()
  await saveDraft(db, sampleDraft('one'))
  const transaction = db.db.transaction('draft-bytes', 'readwrite')
  transaction.objectStore('draft-bytes').delete('one')
  await new Promise(resolve => { transaction.oncomplete = resolve })
  await expect(loadDraft(db, 'one')).rejects.toThrow()
})

test('a write that throws while it is being put together leaves nothing half written: no entry without its bytes (Claude r3 5)', async () => {
  const db = await openDb()
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
    if (this.name === 'draft-bytes') throw new DOMException('full', 'QuotaExceededError')
    return put.apply(this, args)
  }
  try {
    await expect(saveDraft(db, sampleDraft('half'))).rejects.toMatchObject({ name: 'QuotaExceededError' })
  } finally {
    IDBObjectStore.prototype.put = put
  }
  expect(await listDrafts(db)).toEqual([])
  expect(await loadDraft(db, 'half')).toBeNull()
})

import { sealJson, unsealJson } from '../../../src/core/vault/sealing'
import { DRAFTS } from '../../../src/core/vault/vaultDb'
import { DRAFT_FORMAT } from '../../../src/core/persistence/drafts'
import { msg, say } from '../../../src/i18n'

/** Rewrites the stored metadata of a draft as an older or newer version of the app would have left it. */
async function storeFormat(db: TestDb, id: string, format: number | undefined) {
  const place = `${db.id}/drafts/${id}`
  const read = db.db.transaction(DRAFTS, 'readonly').objectStore(DRAFTS).get(id)
  await new Promise(resolve => { read.onsuccess = resolve })
  const stored = await unsealJson<Record<string, unknown>>(db.key, place, read.result)
  expect(stored.format).toBe(DRAFT_FORMAT)
  if (format === undefined) delete stored.format; else stored.format = format
  const sealed = await sealJson(db.key, place, stored)
  const write = db.db.transaction(DRAFTS, 'readwrite')
  write.objectStore(DRAFTS).put(sealed, id)
  await new Promise(resolve => { write.oncomplete = resolve })
}

test('a draft saved before the format field opens as today\'s format; one from a newer version is refused', async () => {
  const db = await openDb()
  await saveDraft(db, sampleDraft('old'))
  await saveDraft(db, sampleDraft('new'))
  await storeFormat(db, 'old', undefined)
  await storeFormat(db, 'new', DRAFT_FORMAT + 1)

  expect((await loadDraft(db, 'old'))!.overlays).toEqual(sampleOverlays())
  await expect(loadDraft(db, 'new')).rejects.toThrow(say(msg('pages.draftTooNew')))
  expect((await listDrafts(db)).map(draft => draft.id)).toEqual(['old'])
  // Left out of the list, but counted, so the list can say so.
  expect(await readDraftList(db)).toMatchObject({ drafts: [{ id: 'old' }], unreadable: 1 })
})
