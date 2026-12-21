import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { EditorState } from '../../../src/core/model'
import { DraftSaver, saveBeforeLeaving, UnsavedDraftError } from '../../../src/core/persistence/draftSaver'
import { deleteDraft, DraftConflictError, listDrafts, loadDraft, revisionOf } from '../../../src/core/persistence/drafts'
import { openDraftDb } from '../vault/testVault'

let state: EditorState, version: number, draft: { id: string; name: string; createdAt: number; bytes: ArrayBuffer } | null, saver: DraftSaver, db: { close(): void } | undefined

beforeEach(async () => {
  state = { overlays: [] }
  version = 0
  draft = { id: 'd', name: 'd.pdf', createdAt: 1, bytes: new Uint8Array([1, 2, 3]).buffer }
  saver = new DraftSaver(async () => (db = await openDraftDb()), () => state, () => draft, () => version)
  await saver.queue(async open => { for (const { id } of await listDrafts(open)) await deleteDraft(open, id) })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); db?.close() })

test('work runs in turn, and a failure stays with its caller', async () => {
  const order: string[] = []
  const first = saver.queue(async () => { await new Promise(resolve => setTimeout(resolve, 5)); order.push('first'); throw new Error('voll') })
  const second = saver.queue(async () => { order.push('second'); return 2 })
  await expect(first).rejects.toThrow('voll')
  expect(await second).toBe(2)
  expect(order).toEqual(['first', 'second'])
})

test('a save describes the moment it was asked for', async () => {
  const saving = saver.save()
  state.overlays.push({ id: 's', pageId: 'p', points: [], color: '#000', width: 1 })
  await saving
  expect((await saver.queue(open => loadDraft(open, 'd')))!.overlays).toEqual([])
})

test('nothing is saved without an open draft', async () => {
  draft = null
  expect(await saver.save()).toBeNull()
})

test('a pause drops a save that was still waiting', async () => {
  const idle = () => {}
  let release = idle
  const blocked = saver.queue(() => new Promise<void>(resolve => { release = resolve }))
  const saving = saver.save()
  saver.pause()
  await vi.waitFor(() => expect(release).not.toBe(idle))
  release()
  await blocked
  expect(await saving).toBeNull()
  expect(await saver.queue(listDrafts)).toEqual([])
})

test('a save after a pause counts again', async () => {
  saver.pause()
  expect(await saver.save()).not.toBeNull()
})

test('deleting after an autosave leaves nothing behind', async () => {
  const saving = saver.save()
  const removing = saver.queue(open => deleteDraft(open, 'd'))
  await Promise.all([saving, removing])
  expect(await saver.queue(listDrafts)).toEqual([])
})

test('rapid changes end up as one save, and a pause or stop cancels it', () => {
  vi.useFakeTimers()
  const save = vi.fn()
  saver.saveSoon(save)
  vi.advanceTimersByTime(300)
  saver.saveSoon(save)
  vi.advanceTimersByTime(300)
  expect(save).not.toHaveBeenCalled()
  vi.advanceTimersByTime(200)
  expect(save).toHaveBeenCalledOnce()
  saver.saveSoon(save)
  saver.pause()
  saver.saveSoon(save)
  saver.stop()
  vi.advanceTimersByTime(1000)
  expect(save).toHaveBeenCalledOnce()
})

async function writes() {
  const put = vi.spyOn(IDBObjectStore.prototype, 'put')
  // The sealed draft record itself, not its bytes: one per write.
  return () => put.mock.calls.filter((call, index) => (put.mock.contexts[index] as IDBObjectStore).name === 'drafts' && call[1] === 'd').length
}

test('asking again for the same moment while it is being written waits for that write', async () => {
  const count = await writes()
  const auto = saver.save()
  const manual = saver.save()
  expect(await manual).toEqual(await auto)
  expect(count()).toBe(1)
})

test('asking again for the same moment after it was written writes nothing new', async () => {
  const count = await writes()
  const auto = await saver.save()
  expect(await saver.save()).toEqual(auto)
  expect(count()).toBe(1)
})

test('a change, another draft or a pause in between is a new moment', async () => {
  const count = await writes()
  await saver.save()
  version += 1
  await saver.save()
  draft = { ...draft!, name: 'neu.pdf' }
  await saver.save()
  saver.pause()
  await saver.save()
  expect(count()).toBe(4)
})

test('other database work in between makes the next save write again', async () => {
  const count = await writes()
  await saver.save()
  await saver.queue(open => deleteDraft(open, 'd'))
  await saver.save()
  expect(count()).toBe(2)
  expect(await saver.queue(listDrafts)).toHaveLength(1)
})

test('when the write it waited for fails, asking again tries once more by itself', async () => {
  const put = IDBObjectStore.prototype.put
  let fail = true
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
    if (fail) { fail = false; throw new DOMException('voll', 'QuotaExceededError') }
    return put.apply(this, args)
  })
  const auto = saver.save()
  const manual = saver.save()
  await expect(auto).rejects.toThrow('voll')
  expect(await manual).not.toBeNull()
  expect(await saver.queue(open => loadDraft(open, 'd'))).not.toBeUndefined()
})

test('a failed write asked for twice is never tried again behind a newer one: the newer state stays (Codex 3)', async () => {
  const put = IDBObjectStore.prototype.put
  let fail = true
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
    if (fail) { fail = false; throw new DOMException('voll', 'QuotaExceededError') }
    return put.apply(this, args)
  })
  let release: (() => void) | null = null
  void saver.queue(() => new Promise<void>(resolve => { release = resolve }))
  await vi.waitFor(() => expect(release).not.toBeNull())
  const auto = saver.save()
  const flushed = saver.save()
  state = { overlays: [{ id: 'neu', pageId: 'p', points: [], color: '#000', width: 1 }] }
  version += 1
  const newer = saver.save()
  release!()
  await expect(auto).rejects.toThrow('voll')
  await Promise.allSettled([flushed, newer])
  expect((await newer)!.overlays).toHaveLength(1)
  expect((await saver.queue(open => loadDraft(open, 'd')))!.overlays).toHaveLength(1)
})

test('a draft still being read when the vault is locked is not held afterwards (Codex 6, Gemini 3)', async () => {
  const held = () => [...(saver as unknown as { opened: Map<string, unknown> }).opened.keys()]
  await saver.save()
  let release: (() => void) | null = null
  void saver.queue(() => new Promise<void>(resolve => { release = resolve }))
  await vi.waitFor(() => expect(release).not.toBeNull())
  const reading = saver.load('d')
  saver.forget()
  release!()
  expect(await reading).not.toBeNull()
  expect(held()).toEqual([])
})

test('leaving saves first and asks nothing when that works', async () => {
  const discard = vi.fn(() => false)
  await saveBeforeLeaving(async () => undefined, discard)
  expect(discard).not.toHaveBeenCalled()
})

test('a failed save keeps the document unless the user discards it', async () => {
  const failing = async () => { throw new Error('voll') }
  await expect(saveBeforeLeaving(failing, () => false)).rejects.toBeInstanceOf(UnsavedDraftError)
  const discard = vi.fn(() => true)
  await expect(saveBeforeLeaving(failing, discard)).resolves.toBeUndefined()
  expect(discard).toHaveBeenCalledWith(expect.objectContaining({ message: 'voll' }))
})

test('two tabs save the same draft: the older one never overwrites the newer, both versions stay (Codex review 1)', async () => {
  const tabState: EditorState = { overlays: [] }
  const tabDraft = { ...draft! }
  const moved: string[] = []
  const other = new DraftSaver(async () => openDraftDb(), () => tabState, () => tabDraft, () => 0, (_, id) => { tabDraft.id = id; moved.push(id) })
  await saver.save()
  expect(await other.load('d')).not.toBeNull()
  state.overlays.push({ id: 'neu', pageId: 'p', points: [], color: '#000', width: 1 })
  version += 1
  await saver.save()
  tabState.overlays.push({ id: 'alt', pageId: 'p', points: [], color: '#f00', width: 1 })
  const kept = await other.save()
  expect(kept!.id).not.toBe('d')
  expect(moved).toEqual([kept!.id])
  expect((await saver.queue(open => loadDraft(open, 'd')))!.overlays.map(o => o.id)).toEqual(['neu'])
  expect((await saver.queue(open => loadDraft(open, kept!.id)))!.overlays.map(o => o.id)).toEqual(['alt'])
  // The tab goes on in its own copy; the other tab's draft stays untouched.
  tabState.overlays.push({ id: 'weiter', pageId: 'p', points: [], color: '#f00', width: 1 })
  await other.save()
  expect((await saver.queue(open => loadDraft(open, 'd')))!.overlays.map(o => o.id)).toEqual(['neu'])
  expect((await saver.queue(listDrafts)).length).toBe(2)
})

test('deleting a draft another tab saved since is refused, and the newer version stays (Codex review 4)', async () => {
  const tabState: EditorState = { overlays: [] }
  const tabDraft = { ...draft! }
  const other = new DraftSaver(async () => openDraftDb(), () => tabState, () => tabDraft, () => 0)
  await saver.save()
  const [listed] = await saver.queue(listDrafts)
  expect(await other.load('d')).not.toBeNull()
  tabState.overlays.push({ id: 'neu', pageId: 'p', points: [], color: '#000', width: 1 })
  await other.save()
  // This tab still knows the draft as it saved it, and the list as it showed it before the confirmation.
  await expect(saver.remove('d', 'own')).rejects.toBeInstanceOf(DraftConflictError)
  await expect(saver.remove('d', listed.revision)).rejects.toBeInstanceOf(DraftConflictError)
  expect((await saver.queue(open => loadDraft(open, 'd')))!.overlays.map(o => o.id)).toEqual(['neu'])
  // The version the other tab knows is the one stored: that deletion goes through.
  await other.remove('d', 'own')
  expect(await saver.queue(listDrafts)).toEqual([])
})

test('a conflict copy written while the open draft is being deleted keeps the deletion off the other tab\'s version', async () => {
  const tabState: EditorState = { overlays: [] }
  const tabDraft = { ...draft! }
  const other = new DraftSaver(async () => openDraftDb(), () => tabState, () => tabDraft, () => 0)
  await saver.save()
  expect(await other.load('d')).not.toBeNull()
  state.overlays.push({ id: 'neu', pageId: 'p', points: [], color: '#000', width: 1 })
  version += 1
  await saver.save()
  // The other tab's save is in flight when it deletes its open draft: the save turns into a copy, the deletion is refused.
  tabState.overlays.push({ id: 'alt', pageId: 'p', points: [], color: '#f00', width: 1 })
  const saving = other.save()
  await expect(other.remove('d', 'own')).rejects.toBeInstanceOf(DraftConflictError)
  const copy = await saving
  expect(copy!.id).not.toBe('d')
  expect(tabDraft.id).toBe(copy!.id)
  expect((await saver.queue(open => loadDraft(open, 'd')))!.overlays.map(o => o.id)).toEqual(['neu'])
})

test('a tab that only opened a draft writes nothing, so the tab working on it gets no conflict copy', async () => {
  const tabState: EditorState = { overlays: [] }
  const tabDraft = { ...draft! }
  const other = new DraftSaver(async () => openDraftDb(), () => tabState, () => tabDraft, () => 0)
  await saver.save()
  const opened = await other.load('d')
  expect(await other.save({ unchanged: true })).toEqual(opened)
  state.overlays.push({ id: 'neu', pageId: 'p', points: [], color: '#000', width: 1 })
  version += 1
  expect((await saver.save())!.id).toBe('d')
  expect((await saver.queue(listDrafts)).length).toBe(1)
  // A change in the opening tab is written as before.
  tabState.overlays.push({ id: 'alt', pageId: 'p', points: [], color: '#f00', width: 1 })
  expect((await other.save())!.id).not.toBe('d')
})

test('only the shown draft is held as opened: another one opened, a switch, a lock let the decrypted drafts go; unchanged, still nothing is written (Codex 4)', async () => {
  const held = () => [...(saver as unknown as { opened: Map<string, unknown> }).opened.keys()]
  await saver.save()
  draft = { id: 'e', name: 'e.pdf', createdAt: 1, bytes: new Uint8Array([4]).buffer }
  await saver.save()
  draft = { id: 'd', name: 'd.pdf', createdAt: 1, bytes: new Uint8Array([1, 2, 3]).buffer }
  await saver.load('d')
  await saver.load('e')
  expect(held()).toEqual(['e'])
  draft = null
  saver.pause()
  expect(held()).toEqual([])
  draft = { id: 'd', name: 'd.pdf', createdAt: 1, bytes: new Uint8Array([1, 2, 3]).buffer }
  await saver.load('d')
  saver.pause()
  expect(held()).toEqual(['d'])
  saver.forget()
  expect(held()).toEqual([])
  const put = vi.spyOn(IDBObjectStore.prototype, 'put')
  expect(await saver.save({ unchanged: true })).toBeNull()
  expect(put).not.toHaveBeenCalled()
})

test('a save stores a picture of the first page beside the draft, and draws it again only when the first page changes', async () => {
  let key = 'seite-1', drawn = 0
  const stored: string[] = []
  const pictured = new DraftSaver(async () => (db = await openDraftDb()), () => state, () => draft, () => version, undefined, undefined, {
    source: () => ({ key, make: async () => `data:image/jpeg;base64,BILD${++drawn}` }),
    stored: (_id, image) => stored.push(image),
  })
  const before = (await pictured.save())!
  await vi.waitFor(() => expect(stored).toEqual(['data:image/jpeg;base64,BILD1']))
  version += 1
  await pictured.save()
  key = 'seite-2'
  version += 1
  const last = (await pictured.save())!
  await vi.waitFor(() => expect(stored).toEqual(['data:image/jpeg;base64,BILD1', 'data:image/jpeg;base64,BILD2']))
  expect(drawn).toBe(2)
  const [entry] = await pictured.queue(listDrafts)
  expect(entry.preview).toBe('data:image/jpeg;base64,BILD2')
  // The picture is no new state of the draft: what this tab last wrote is still what lies stored.
  expect(entry.revision).toEqual(revisionOf(last))
  expect(before.id).toBe('d')
})

test('a save while the viewer still shows other pages stores no picture; the next save once they show draws it', async () => {
  let shown = false
  const stored: string[] = []
  const pictured = new DraftSaver(async () => (db = await openDraftDb()), () => state, () => draft, () => version, undefined, undefined, {
    source: () => shown ? { key: 'geschwärzt', make: async () => 'data:image/jpeg;base64,NEU' } : null,
    stored: (_id, image) => stored.push(image),
  })
  await pictured.save()
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(stored).toEqual([])
  shown = true
  version += 1
  await pictured.save()
  await vi.waitFor(() => expect(stored).toEqual(['data:image/jpeg;base64,NEU']))
})
