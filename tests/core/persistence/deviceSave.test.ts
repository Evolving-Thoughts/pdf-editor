import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { addOverlay, updateOverlay } from '../../../src/core/commands'
import type { DocumentSwitch, LeaveGuard } from '../../../src/core/documentSwitch'
import { EditorStore } from '../../../src/core/editorStore'
import type { Textbox } from '../../../src/core/model'
import { DeviceSave, manualFor, type RecentProblem } from '../../../src/core/persistence/deviceSave'
import { deleteDraft, listDrafts, loadDraft } from '../../../src/core/persistence/drafts'
import { msg } from '../../../src/i18n'
import { openDraftDb } from '../vault/testVault'

type Draft = { id: string; name: string; createdAt: number; bytes: ArrayBuffer; madeHere?: boolean }
const draftOf = (id: string): Draft => ({ id, name: `${id}.pdf`, createdAt: 1, bytes: new Uint8Array([1, 2, 3]).buffer })
const box: Textbox = { id: 't', pageId: 'p', x: 1, y: 1, text: 'alt', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }

let store: EditorStore, draft: Draft | null, db: { close(): void } | undefined, device: DeviceSave
let answerUnsaved = false, warned: RecentProblem[], disconnect: () => void
/** The document session as the holder sees it: a guard list and the signal. */
const documents = { guards: [] as LeaveGuard[], listeners: new Set<() => void>(), takeOver(next: Draft | null) {
  draft = next
  documents.listeners.forEach(listener => listener())
} }
const documentSwitch: DocumentSwitch = {
  guard: guard => { documents.guards.push(guard); return () => { documents.guards = documents.guards.filter(other => other !== guard) } },
  onDocument: listener => { documents.listeners.add(listener); return () => { documents.listeners.delete(listener) } },
}
/** A textbox being typed into, as TextboxView reports it: its commit writes the text as one command. */
function typeInto(text: string) {
  store.typed.set(box.id, text, () => store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text }, msg('objects.undo.text'))))
}

/** Holds the save queue until the returned release is called. */
async function holdQueue() {
  let release: (() => void) | null = null
  void device.saver.queue(() => new Promise<void>(resolve => { release = resolve }))
  await vi.waitFor(() => expect(release).not.toBeNull())
  return release!
}

/** A vault that is always open, for the tests about saving rather than about the vault. */
const openVault = { isOpen: () => true, subscribe: () => () => undefined }

beforeEach(async () => {
  store = new EditorStore()
  store.dispatch(addOverlay(box))
  draft = draftOf('a')
  warned = []
  answerUnsaved = false
  documents.guards = []
  documents.listeners.clear()
  device = new DeviceSave({ vault: openVault,
    open: async () => (db = await openDraftDb()), store, draft: () => draft,
    confirmUnsaved: async () => answerUnsaved, warn: (_problem, kind) => { warned.push(kind) },
  })
  await device.saver.queue(async open => { for (const { id } of await listDrafts(open)) await deleteDraft(open, id) })
  disconnect = device.connect(documentSwitch)
  await vi.waitFor(() => expect(device.state.loaded).toBe(true))
})
afterEach(() => { disconnect(); db?.close() })

describe('Speichern auf dem Gerät (T34.2)', () => {
  test('Strg+S while typing saves the typed text, without leaving the field', async () => {
    typeInto('neu getippt')
    await device.saveNow()
    expect((await device.saver.queue(open => loadDraft(open, 'a')))!.overlays).toMatchObject([{ id: 't', text: 'neu getippt' }])
    expect(store.typed.current.size).toBe(0)
    expect(manualFor(device.state.manual, 'a')).toMatchObject({ kind: 'saved' })
    expect(device.state.recent.map(item => item.id)).toEqual(['a'])
  })

  test('a save that finishes after Dokument wechseln is ignored', async () => {
    const release = await holdQueue()
    const saving = device.saveNow()
    expect(device.state.manual).toMatchObject({ kind: 'saving', draftId: 'a' })
    documents.takeOver(draftOf('b'))
    release()
    await saving
    expect(device.state.manual).toEqual({ kind: 'none' })
    expect(manualFor(device.state.manual, 'b').kind).toBe('none')
    expect(await device.saver.queue(open => loadDraft(open, 'a'))).toBeNull()
  })

  test('typing in the search leaves „Gespeichert“; typed text in the document or an edit ends it', async () => {
    await device.saveNow()
    expect(device.state.manual.kind).toBe('saved')
    // The search (or a checkbox in the footer) neither changes the document nor types into it: nothing reaches the holder.
    expect(device.state.manual.kind).toBe('saved')
    typeInto('x')
    expect(device.state.manual.kind).toBe('none')
    store.typed.clear(box.id)
    await device.saveNow()
    store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'neu' }, msg('objects.undo.text')))
    expect(device.state.manual.kind).toBe('none')
  })

  test('typing during the save: the result is not called saved', async () => {
    const release = await holdQueue()
    const saving = device.saveNow()
    typeInto('später')
    release()
    await saving
    expect(device.state.manual.kind).toBe('none')
  })

  test('a failed manual save says so and names the draft', async () => {
    vi.spyOn(device.saver, 'save').mockRejectedValueOnce(new Error('voll'))
    await device.saveNow()
    expect(device.state.manual).toMatchObject({ kind: 'failed', draftId: 'a' })
    expect(device.state.auto).toEqual({ kind: 'failed', draftId: 'a' })
    expect(warned).toEqual(['saveFailedRetry'])
  })

  test('a failed manual save ends once a later save covers it; one begun before it does not end it (Codex 7, Gemini 8.1)', async () => {
    const told: boolean[] = []
    disconnect()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async () => answerUnsaved, warn: (_problem, kind) => { warned.push(kind) }, unsaved: unsaved => { told.push(unsaved) },
    })
    disconnect = device.connect(documentSwitch)
    store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'früher' }, msg('objects.undo.text')))
    const release = await holdQueue()
    const earlier = device.persist()
    store.dispatch(updateOverlay(box.id, { text: 'früher' }, { text: 'später' }, msg('objects.undo.text')))
    vi.spyOn(device.saver, 'save').mockRejectedValueOnce(new Error('voll'))
    await device.saveNow()
    expect(device.state.manual).toMatchObject({ kind: 'failed', draftId: 'a' })
    release()
    await earlier
    expect(device.state.manual.kind).toBe('failed')
    expect(told.at(-1)).toBe(true)
    await device.persist()
    expect(device.state.manual).toEqual({ kind: 'none' })
    expect(told.at(-1)).toBe(false)
  })

  test('a paragraph draft changed while the manual save runs: it is not called saved (Codex 8)', async () => {
    let drafts: Record<string, string> | undefined = { 'p\u0001x': 'eins' }
    const listeners = new Set<() => void>()
    disconnect()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      sourceDrafts: { current: () => drafts, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } } },
    })
    disconnect = device.connect(documentSwitch)
    const release = await holdQueue()
    const saving = device.saveNow()
    drafts = { 'p\u0001x': 'zwei' }
    listeners.forEach(listener => listener())
    release()
    await saving
    expect(device.state.manual.kind).toBe('none')
  })

  test('leaving saves first, with what is being typed', async () => {
    typeInto('vor dem Wechsel')
    expect(await documents.guards[0].mayLeave('switch')).toBe(true)
    expect((await device.saver.queue(open => loadDraft(open, 'a')))!.overlays).toMatchObject([{ text: 'vor dem Wechsel' }])
  })

  test('leaving after a failed save asks; kept, the document stays', async () => {
    vi.spyOn(device.saver, 'save').mockRejectedValue(new Error('voll'))
    expect(await documents.guards[0].mayLeave('switch')).toBe(false)
    expect(warned).toEqual(['previousNotSaved'])
    answerUnsaved = true
    expect(await documents.guards[0].mayLeave('switch')).toBe(true)
  })

  test('deleting the shown draft needs no save', async () => {
    const save = vi.spyOn(device.saver, 'save')
    expect(await documents.guards[0].mayLeave('delete')).toBe(true)
    expect(save).not.toHaveBeenCalled()
  })

  test('typed text is saved after a short pause as typed, the field stays open; only then is it called saved (Claude 1, Codex 1, Gemini 1)', async () => {
    await device.saveNow()
    const version = store.getVersion()
    vi.useFakeTimers()
    try {
      typeInto('getippt')
      expect(device.state.pending).toBe(true)
      await vi.advanceTimersByTimeAsync(600)
    } finally { vi.useRealTimers() }
    await vi.waitFor(() => expect(device.state.pending).toBe(false))
    expect((await device.saver.queue(open => loadDraft(open, 'a')))!.overlays).toMatchObject([{ id: 't', text: 'getippt' }])
    // Still being typed: no command, nothing committed, the field goes on.
    expect(store.typed.current.get(box.id)).toBe('getippt')
    expect(store.getVersion()).toBe(version)
    expect(store.state.overlays).toMatchObject([{ text: 'alt' }])
    expect(device.state.auto).toMatchObject({ kind: 'saved', draftId: 'a' })
  })

  test('typing on without a pause is still saved every few seconds (Codex 1)', async () => {
    vi.useFakeTimers()
    try {
      for (let i = 1; i <= 20; i += 1) {
        typeInto('x'.repeat(i))
        await vi.advanceTimersByTimeAsync(200)
      }
    } finally { vi.useRealTimers() }
    await vi.waitFor(async () => expect((await device.saver.queue(open => loadDraft(open, 'a')))!.overlays[0]).toMatchObject({ text: expect.stringMatching(/^x{5,}$/) }))
  })

  test('open „Text ändern“ drafts are saved beside the document and read back; opening alone writes nothing (Claude 1)', async () => {
    let drafts: Record<string, string> | undefined = undefined
    const listeners = new Set<() => void>()
    const change = (next: Record<string, string> | undefined) => { drafts = next; listeners.forEach(listener => listener()) }
    disconnect()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      sourceDrafts: { current: () => drafts, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } } },
    })
    disconnect = device.connect(documentSwitch)
    vi.useFakeTimers()
    try {
      change({ 'p\u0001x': 'Absatz neu' })
      expect(device.state.pending).toBe(true)
      await vi.advanceTimersByTimeAsync(600)
    } finally { vi.useRealTimers() }
    await vi.waitFor(() => expect(device.state.pending).toBe(false))
    const stored = (await device.saver.load('a'))!
    expect(stored.sourceDrafts).toEqual({ 'p\u0001x': 'Absatz neu' })
    // The same document opened again with its drafts: nothing changed, nothing is written.
    store.restore(stored)
    const write = vi.spyOn(device.saver, 'queue')
    drafts = stored.sourceDrafts
    documents.takeOver({ ...draftOf('a') })
    expect(await device.persist()).toBe(stored)
    expect(write).not.toHaveBeenCalled()
  })

  test('going out of sight writes what waits at once, typed text included; nothing waits, nothing is written (Claude 2, Codex 1, Gemini 1)', async () => {
    let hide = () => undefined as void
    disconnect()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      hidden: listener => { hide = listener; return () => undefined },
    })
    disconnect = device.connect(documentSwitch)
    await device.saveNow()
    const save = vi.spyOn(device.saver, 'save')
    hide()
    expect(save).not.toHaveBeenCalled()
    vi.useFakeTimers()
    try {
      store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'geändert' }, msg('objects.undo.text')))
      typeInto('geändert und getippt')
      hide()
      // Well before the pause the save waits for.
      await vi.advanceTimersByTimeAsync(50)
    } finally { vi.useRealTimers() }
    await vi.waitFor(() => expect(device.state.pending).toBe(false))
    expect((await device.saver.queue(open => loadDraft(open, 'a')))!.overlays).toMatchObject([{ text: 'geändert und getippt' }])
    expect(store.typed.current.size).toBe(1)
  })

  test('every change saves soon; Dokument wechseln drops what waits for the old one and saves the new one', async () => {
    vi.useFakeTimers()
    try {
      store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'bald' }, msg('objects.undo.text')))
      documents.takeOver(draftOf('b'))
      await vi.advanceTimersByTimeAsync(1000)
    } finally { vi.useRealTimers() }
    expect((await device.saver.queue(listDrafts)).map(({ id }) => id)).toEqual(['b'])
  })
})

describe('T35.2: a page state that was never shown is not saved', () => {
  test('a save held back by pages that failed is said, a manual save too; once the pages show it is saved and no longer said', async () => {
    disconnect()
    let view: 'shown' | 'building' | 'failed' = 'failed'
    const pageListeners = new Set<() => void>()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async () => answerUnsaved, warn: (_problem, kind) => { warned.push(kind) },
      pages: { view: () => view, subscribe: listener => { pageListeners.add(listener); return () => { pageListeners.delete(listener) } } },
    })
    disconnect = device.connect(documentSwitch)
    expect(device.state.heldForPages).toBe(false)
    await device.saveNow()
    expect(device.state.heldForPages).toBe(true)
    expect(device.state.manual).toEqual({ kind: 'none' })
    expect(await device.saver.queue(open => loadDraft(open, 'a'))).toBeNull()
    view = 'shown'
    pageListeners.forEach(listener => listener())
    expect(device.state.heldForPages).toBe(false)
    await vi.waitFor(async () => expect(await device.saver.queue(open => loadDraft(open, 'a'))).not.toBeNull(), { timeout: 3000 })
  })

  test('pages shown again without a word from them (undo to the pages drawn): the next save ends „held back“ (Gemini 8.2)', async () => {
    disconnect()
    let view: 'shown' | 'failed' = 'failed'
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      pages: { view: () => view, subscribe: () => () => undefined },
    })
    disconnect = device.connect(documentSwitch)
    await device.persist()
    expect(device.state.heldForPages).toBe(true)
    view = 'shown'
    await device.persist()
    expect(device.state.heldForPages).toBe(false)
    expect(device.unsaved).toBe(false)
  })

  test('a rebuild that is only running is not said as held back', async () => {
    disconnect()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async () => answerUnsaved, warn: (_problem, kind) => { warned.push(kind) },
      pages: { view: () => 'building', subscribe: () => () => undefined },
    })
    disconnect = device.connect(documentSwitch)
    expect(await device.persist()).toBeNull()
    expect(device.state.heldForPages).toBe(false)
  })

  test('a rebuild that fails while a save waits for it is said as held back, without another edit (Codex r5 5)', async () => {
    disconnect()
    let view: 'shown' | 'building' | 'failed' = 'building'
    const pageListeners = new Set<() => void>()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      pages: { view: () => view, subscribe: listener => { pageListeners.add(listener); return () => { pageListeners.delete(listener) } } },
    })
    disconnect = device.connect(documentSwitch)
    expect(await device.persist()).toBeNull()
    expect(device.state.heldForPages).toBe(false)
    view = 'failed'
    pageListeners.forEach(listener => listener())
    expect(device.state.heldForPages).toBe(true)
    expect(device.unsaved).toBe(true)
    view = 'shown'
    pageListeners.forEach(listener => listener())
    expect(device.state.heldForPages).toBe(false)
  })

  test('leaving while the pages are still being built waits for them, then saves (review T35)', async () => {
    disconnect()
    let view: 'shown' | 'building' | 'failed' = 'building'
    const pageListeners = new Set<() => void>()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async () => answerUnsaved, warn: (_problem, kind) => { warned.push(kind) },
      pages: { view: () => view, subscribe: listener => { pageListeners.add(listener); return () => { pageListeners.delete(listener) } } },
    })
    disconnect = device.connect(documentSwitch)
    let left = false
    const leaving = device.mayLeave('switch').then(answer => { left = answer })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(left).toBe(false)
    view = 'shown'
    pageListeners.forEach(listener => listener())
    await leaving
    expect(left).toBe(true)
    expect(await device.saver.queue(open => loadDraft(open, 'a'))).not.toBeNull()
  })

  test('while the pages are not shown nothing is written; once they are shown, the state is saved', async () => {
    disconnect()
    let view: 'shown' | 'building' | 'failed' = 'failed'
    const pageListeners = new Set<() => void>()
    device = new DeviceSave({ vault: openVault,
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async () => answerUnsaved, warn: (_problem, kind) => { warned.push(kind) },
      pages: { view: () => view, subscribe: listener => { pageListeners.add(listener); return () => { pageListeners.delete(listener) } } },
    })
    disconnect = device.connect(documentSwitch)
    expect(await device.persist()).toBeNull()
    expect(await device.saver.queue(open => loadDraft(open, 'a'))).toBeNull()
    view = 'shown'
    pageListeners.forEach(listener => listener())
    await vi.waitFor(async () => expect(await device.saver.queue(open => loadDraft(open, 'a'))).not.toBeNull(), { timeout: 3000 })
  })
})

describe('T39.1: without an open vault nothing is saved', () => {
  test('declined or locked: edits write nothing, the list is empty, leaving with changes asks; opening the vault saves', async () => {
    disconnect()
    let open = false, asked: string[] = []
    const vaultListeners = new Set<() => void>()
    device = new DeviceSave({
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async why => { asked.push(why); return answerUnsaved }, warn: (_problem, kind) => { warned.push(kind) },
      vault: { isOpen: () => open, subscribe: listener => { vaultListeners.add(listener); return () => { vaultListeners.delete(listener) } } },
    })
    const puts = vi.spyOn(IDBObjectStore.prototype, 'put')
    disconnect = device.connect(documentSwitch)
    await vi.waitFor(() => expect(device.state.loaded).toBe(true))
    expect(device.state.recent).toEqual([])
    typeInto('nie gespeichert')
    store.typed.commitAll()
    await device.saveNow()
    expect(await device.persist()).toBeNull()
    await new Promise(resolve => setTimeout(resolve, 700))
    expect(puts).not.toHaveBeenCalled()
    expect(device.state.auto).toEqual({ kind: 'idle' })
    expect(warned).toEqual([])
    expect(await device.mayLeave('switch')).toBe(false)
    expect(asked).toEqual(['noVault'])
    answerUnsaved = true
    expect(await device.mayLeave('switch')).toBe(true)
    puts.mockRestore()

    open = true
    vaultListeners.forEach(listener => listener())
    await vi.waitFor(async () => expect((await device.saver.queue(o => loadDraft(o, 'a')))?.overlays).toMatchObject([{ text: 'nie gespeichert' }]), { timeout: 3000 })
    await vi.waitFor(() => expect(device.state.recent.map(d => d.id)).toEqual(['a']))
    open = false
    vaultListeners.forEach(listener => listener())
    expect(device.state.recent).toEqual([])
    asked = []
  })
})

describe('Codex review 4/5: leaving never counts a save that did not happen as done', () => {
  function withPages(view: () => 'shown' | 'building' | 'failed', isOpen: () => boolean = () => true) {
    disconnect()
    const pageListeners = new Set<() => void>(), vaultListeners = new Set<() => void>(), asked: string[] = []
    device = new DeviceSave({
      open: async () => (db = await openDraftDb()), store, draft: () => draft,
      confirmUnsaved: async why => { asked.push(why); return answerUnsaved }, warn: (_problem, kind) => { warned.push(kind) },
      pages: { view, subscribe: listener => { pageListeners.add(listener); return () => { pageListeners.delete(listener) } } },
      vault: { isOpen, subscribe: listener => { vaultListeners.add(listener); return () => { vaultListeners.delete(listener) } } },
    })
    disconnect = device.connect(documentSwitch)
    return { asked, pagesChanged: () => pageListeners.forEach(l => l()), vaultChanged: () => vaultListeners.forEach(l => l()) }
  }

  test('the vault is reset in another tab while leaving waits for the pages: leaving asks (Codex review 4)', async () => {
    let view: 'shown' | 'building' = 'building', open = true
    const { asked, pagesChanged, vaultChanged } = withPages(() => view, () => open)
    const leaving = device.mayLeave('switch')
    await new Promise(resolve => setTimeout(resolve, 20))
    open = false
    vaultChanged()
    view = 'shown'
    pagesChanged()
    expect(await leaving).toBe(false)
    expect(asked).toEqual(['noVault'])
  })

  test('pages that could not be built: leaving with changes asks, the last good save stays (Codex review 5)', async () => {
    const { asked } = withPages(() => 'failed')
    expect(await device.mayLeave('switch')).toBe(false)
    expect(asked).toEqual(['failed'])
    answerUnsaved = true
    expect(await device.mayLeave('switch')).toBe(true)
    expect(await device.saver.queue(open => loadDraft(open, 'a'))).toBeNull()
  })
})

test('a PDF made in the app (a scan opened as a new PDF) exists only here: leaving it without a vault asks, unchanged too (Gemini review 2)', async () => {
  disconnect()
  const asked: string[] = []
  store = new EditorStore()
  draft = { ...draftOf('scan'), madeHere: true }
  device = new DeviceSave({
    open: async () => (db = await openDraftDb()), store, draft: () => draft,
    confirmUnsaved: async why => { asked.push(why); return answerUnsaved }, warn: (_problem, kind) => { warned.push(kind) },
    vault: { isOpen: () => false, subscribe: () => () => undefined },
  })
  disconnect = device.connect(documentSwitch)
  expect(store.canUndo).toBe(false)
  expect(await device.mayLeave('switch')).toBe(false)
  expect(asked).toEqual(['noVault'])
})

describe('closing the tab asks only while something would be lost (Claude 3)', () => {
  let told: boolean[], vaultOpen: boolean
  const vaultListeners = new Set<() => void>()
  function connect(next: Draft | null, fresh = new EditorStore()) {
    disconnect()
    told = []
    store = fresh
    draft = next
    device = new DeviceSave({
      open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      vault: { isOpen: () => vaultOpen, subscribe: listener => { vaultListeners.add(listener); return () => { vaultListeners.delete(listener) } } },
      unsaved: unsaved => { told.push(unsaved) },
    })
    disconnect = device.connect(documentSwitch)
  }

  test('without a vault: a change, typed text or a scan made here', () => {
    vaultOpen = false
    connect(draftOf('a'))
    expect(device.unsaved).toBe(false)
    store.typed.set('t', 'x')
    expect(told).toEqual([true])
    store.typed.clear('t')
    expect(told).toEqual([true, false])
    store.dispatch(addOverlay(box))
    expect(told).toEqual([true, false, true])
    connect({ ...draftOf('scan'), madeHere: true })
    expect(told).toEqual([true])
  })

  test('without a vault: a „Text ändern“ draft typed or dropped is asked about, or no longer (Codex 5, Gemini 4)', () => {
    vaultOpen = false
    let drafts: Record<string, string> | undefined
    const listeners = new Set<() => void>()
    disconnect()
    told = []
    store = new EditorStore()
    draft = draftOf('a')
    device = new DeviceSave({
      open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      vault: { isOpen: () => vaultOpen, subscribe: () => () => undefined },
      sourceDrafts: { current: () => drafts, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } } },
      unsaved: unsaved => { told.push(unsaved) },
    })
    disconnect = device.connect(documentSwitch)
    drafts = { 'p\u0001x': 'Absatz' }
    listeners.forEach(listener => listener())
    expect(told).toEqual([true])
    drafts = {}
    listeners.forEach(listener => listener())
    expect(told).toEqual([true, false])
  })

  test('text in the fragment field of „Text ändern“ is in no save: closing asks, and it does not go to another tab', async () => {
    vaultOpen = true
    let loose = false
    const listeners = new Set<() => void>()
    disconnect()
    told = []
    store = new EditorStore()
    draft = draftOf('a')
    device = new DeviceSave({
      open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      vault: { isOpen: () => vaultOpen, subscribe: () => () => undefined },
      sourceDrafts: { current: () => undefined, loose: () => loose, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } } },
      unsaved: unsaved => { told.push(unsaved) },
    })
    disconnect = device.connect(documentSwitch)
    await device.persist()
    expect(device.state.loose).toBe(false)
    const type = (now: boolean) => { loose = now; listeners.forEach(listener => listener()) }
    type(true)
    await device.saveNow()
    // Everything else is saved; the field is not.
    expect(device.state).toMatchObject({ loose: true, pending: false })
    expect(device.unsaved).toBe(true)
    expect(told.at(-1)).toBe(true)
    expect(await device.handOver()).toBe(false)
    type(false)
    expect(told.at(-1)).toBe(false)
    expect(await device.handOver()).toBe(true)
  })

  test('where the changes stand, for the page after a display error', async () => {
    expect(device.standing).toBe('saved')
    store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'neu' }, msg('objects.undo.text')))
    expect(device.standing).toBe('saving')
    await device.persist()
    expect(device.standing).toBe('saved')
    vi.spyOn(device.saver, 'save').mockRejectedValueOnce(new Error('kaputt'))
    await device.saveNow()
    expect(device.standing).toBe('kept')
  })

  test('where the changes stand without a vault: kept only here, or nothing to save; without a document nothing', () => {
    vaultOpen = false
    connect(draftOf('a'))
    expect(device.standing).toBe('unchanged')
    store.dispatch(addOverlay(box))
    expect(device.standing).toBe('kept')
    connect(null)
    expect(device.standing).toBe('none')
  })

  test('locking after the state was saved asks nothing; an edit after it, or a reset vault, does (Gemini 8.3)', async () => {
    vaultOpen = true
    let vaultId: string | null = 'v1'
    disconnect()
    told = []
    store = new EditorStore()
    draft = draftOf('a')
    device = new DeviceSave({
      open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
      vault: { isOpen: () => vaultOpen, id: () => vaultId, subscribe: listener => { vaultListeners.add(listener); return () => { vaultListeners.delete(listener) } } },
      unsaved: unsaved => { told.push(unsaved) },
    })
    disconnect = device.connect(documentSwitch)
    await vi.waitFor(() => expect(device.state.loaded).toBe(true))
    store.dispatch(addOverlay(box))
    await device.persist()
    expect(device.unsaved).toBe(false)
    vaultOpen = false
    vaultListeners.forEach(listener => listener())
    expect(device.unsaved).toBe(false)
    expect(told.at(-1)).toBe(false)
    vaultId = null
    vaultListeners.forEach(listener => listener())
    expect(device.unsaved).toBe(true)
    vaultId = 'v1'
    store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'neu' }, msg('objects.undo.text')))
    expect(device.unsaved).toBe(true)
    expect(told.at(-1)).toBe(true)
  })

  test('with the vault: while a save waits or runs, and after it failed; saved, the tab closes freely', async () => {
    vaultOpen = true
    connect(draftOf('a'))
    await vi.waitFor(() => expect(device.state.loaded).toBe(true))
    await device.persist()
    expect(device.unsaved).toBe(false)
    store.dispatch(addOverlay(box))
    expect(told.at(-1)).toBe(true)
    await device.persist()
    expect(told.at(-1)).toBe(false)
    vi.spyOn(device.saver, 'save').mockRejectedValueOnce(new Error('voll'))
    store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'neu' }, msg('objects.undo.text')))
    await device.persist().catch(() => undefined)
    expect(device.state.auto.kind).toBe('failed')
    expect(told.at(-1)).toBe(true)
    await device.persist()
    expect(told.at(-1)).toBe(false)
  })
})

test('a list read while the vault is locked does not come back afterwards: the names stay sealed (Gemini 15)', async () => {
  disconnect()
  let open = true
  const listeners = new Set<() => void>()
  device = new DeviceSave({
    open: async () => (db = await openDraftDb()), store, draft: () => draft, confirmUnsaved: async () => answerUnsaved, warn: () => undefined,
    vault: { isOpen: () => open, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } } },
  })
  disconnect = device.connect(documentSwitch)
  await device.persist()
  expect(device.state.recent).toHaveLength(1)
  const release = await holdQueue()
  const reading = device.load(), refreshing = device.refresh()
  open = false
  listeners.forEach(listener => listener())
  release()
  await Promise.all([reading, refreshing])
  expect(device.state.recent).toEqual([])
})

test('a full storage keeps the list: it is read anyway and the problem says to delete older entries (Gemini 5)', async () => {
  await device.persist()
  draft = draftOf('b')
  documents.takeOver(draft)
  store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'voll' }, msg('objects.undo.text')))
  vi.spyOn(device.saver, 'save').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
  await device.refresh()
  expect(device.state.recent.map(item => item.id)).toEqual(['a'])
  expect(device.state.problem).toBe('storageFull')
  expect(warned.at(-1)).toBe('storageFull')
  await device.persist().catch(problem => device.report(problem, 'saveFailed'))
  expect(device.state.problem).toBe('storageFull')
  // Not a full storage: said as before.
  vi.spyOn(device.saver, 'save').mockRejectedValue(new Error('anders'))
  await device.refresh()
  expect(device.state.problem).toBe('saveFailed')
  expect(device.state.recent.map(item => item.id)).toEqual(['a'])
})

describe('Ein PDF, ein schreibender Tab: handing the shown draft to another tab', () => {
  test('what is typed is saved with it, and nobody is asked', async () => {
    typeInto('neu')
    expect(await device.handOver()).toBe(true)
    const stored = await device.saver.queue(open => loadDraft(open, 'a'))
    expect(stored?.overlays.map(overlay => (overlay as Textbox).text)).toEqual(['neu'])
  })

  test('changes made while it is being written are written too', async () => {
    const release = await holdQueue()
    const handing = device.handOver()
    await Promise.resolve()
    store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'später' }, msg('objects.undo.text')))
    release()
    expect(await handing).toBe(true)
    const stored = await device.saver.queue(open => loadDraft(open, 'a'))
    expect(stored?.overlays.map(overlay => (overlay as Textbox).text)).toEqual(['später'])
  })

  test('a draft that cannot be saved is not handed over: it stays where it is', async () => {
    disconnect()
    device = new DeviceSave({
      open: async () => { throw new Error('storage gone') }, store, draft: () => draft,
      confirmUnsaved: async () => true, warn: (_problem, kind) => { warned.push(kind) }, vault: openVault,
    })
    disconnect = device.connect(documentSwitch)
    expect(await device.handOver()).toBe(false)
  })

  test('without a vault, a changed draft stays; an unchanged one has nothing to lose', async () => {
    const without = (next: EditorStore) => {
      disconnect()
      device = new DeviceSave({
        open: async () => (db = await openDraftDb()), store: next, draft: () => draft,
        confirmUnsaved: async () => true, warn: () => undefined, vault: { isOpen: () => false, subscribe: () => () => undefined },
      })
      disconnect = device.connect(documentSwitch)
    }
    without(store)
    expect(await device.handOver()).toBe(false)
    without(new EditorStore())
    expect(await device.handOver()).toBe(true)
  })
})

test('a save refused by a full storage is known as that, and deleting an older entry tries it again', async () => {
  const save = vi.spyOn(device.saver, 'save').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
  store.dispatch(updateOverlay(box.id, { text: 'alt' }, { text: 'voll' }, msg('objects.undo.text')))
  await device.persist().catch(problem => device.report(problem, 'saveFailed'))
  expect(device.state.auto).toEqual({ kind: 'failed', draftId: 'a', full: true })
  // Another reason now: the line must not go on asking for room.
  save.mockRejectedValue(new Error('anders'))
  await device.persist().catch(() => undefined)
  expect(device.state.auto).toEqual({ kind: 'failed', draftId: 'a' })
  save.mockRestore()
  device.forget('older')
  await vi.waitFor(() => expect(device.state.auto).toMatchObject({ kind: 'saved', recovered: true }), 5000)
  expect((await device.saver.queue(open => loadDraft(open, 'a')))!.overlays).toMatchObject([{ text: 'voll' }])
})

test('entries that do not open are counted beside the list, also when nothing else is there', async () => {
  expect(device.state.unreadable).toBe(0)
  await device.saver.queue(async open => {
    const write = open.db.transaction('drafts', 'readwrite')
    write.objectStore('drafts').put({ iv: new Uint8Array(12), data: new ArrayBuffer(20) }, 'kaputt')
    await new Promise(resolve => { write.oncomplete = resolve })
  })
  await device.load()
  expect(device.state).toMatchObject({ recent: [], unreadable: 1, problem: null })
  await device.saver.queue(open => deleteDraft(open, 'kaputt'))
})
