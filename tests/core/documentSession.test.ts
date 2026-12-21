import { beforeEach, describe, expect, test, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { addOverlay } from '../../src/core/commands'
import { DocumentSession, type DraftPorts, type FilePorts } from '../../src/core/documentSession'
import { LeaveFailedError, type LeaveReason } from '../../src/core/documentSwitch'
import { EditorMode } from '../../src/core/editorMode'
import { EditorViews } from '../../src/core/editorViews'
import { FoilLift, isLifted } from '../../src/core/foilLift'
import type { Signature } from '../../src/core/signature'
import { EditorStore } from '../../src/core/editorStore'
import { exportChange } from '../../src/core/exportName'
import { movePage } from '../../src/core/pages'
import type { PdfHandle } from '../../src/core/pdf/loadPdf'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import type { Textbox } from '../../src/core/model'
import type { DraftRecord } from '../../src/core/persistence/drafts'
import { msg } from '../../src/i18n'
import { lockReason } from '../../src/core/locks'
import { SourceTextSession, type SessionScreen } from '../../src/core/sourceText/session'

const handle = () => ({ destroy: vi.fn(async () => undefined) }) as unknown as PdfHandle & { destroy: ReturnType<typeof vi.fn> }
const pdfBytes = async (pages = 2) => {
  const doc = await PDFDocument.create()
  for (let index = 0; index < pages; index++) doc.addPage([200, 300])
  return doc.save()
}
const file = async (name: string) => new File([(await pdfBytes()).slice()], name, { type: 'application/pdf' })
const box = (pageId: string): Textbox => ({ id: 't', pageId, x: 1, y: 1, text: 'x', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false })

let store: EditorStore, handles: ReturnType<typeof handle>[], session: DocumentSession
const ports = (extra: Partial<FilePorts> = {}): FilePorts => ({ askPassword: async () => null, ...extra })
/** While set, each load waits until the test lets it through (or fails it). */
let gated = false
const gates: { pass(): void; fail(problem: Error): void }[] = []
const flush = () => new Promise(resolve => setTimeout(resolve, 20))

beforeEach(() => {
  store = new EditorStore()
  handles = []
  gated = false
  gates.length = 0
  session = new DocumentSession(store, async () => {
    if (gated) await new Promise<void>((pass, fail) => { gates.push({ pass, fail }) })
    const next = handle()
    handles.push(next)
    return next
  })
})
/** Waits until a gated load is waiting. */
async function gate(count = 1) {
  for (let tries = 0; gates.length < count && tries < 100; tries++) await flush()
  return gates[count - 1]
}

test('opening a file publishes it and releases the previous document once', async () => {
  expect(await session.openFile(await file('a.pdf'), ports())).toBe(true)
  const first = session.pdf
  expect(session.draft?.name).toBe('a.pdf')
  expect(store.state.pages).toHaveLength(2)
  expect(session.pagesStale).toBe(false)
  expect(session.busy).toBe(false)
  await session.openFile(await file('b.pdf'), ports())
  expect(session.pdf).not.toBe(first)
  expect(handles[0].destroy).toHaveBeenCalledOnce()
  expect(handles[1].destroy).not.toHaveBeenCalled()
})

test('a newer opening wins, and the older one leaves nothing behind', async () => {
  gated = true
  const slow = session.openFile(await file('slow.pdf'), ports())
  const late = await gate()
  gated = false
  expect(await session.openFile(await file('fast.pdf'), ports())).toBe(true)
  late.pass()
  expect(await slow).toBe(false)
  expect(session.draft?.name).toBe('fast.pdf')
  expect(session.busy).toBe(false)
  expect(handles.map(item => item.destroy.mock.calls.length)).toEqual([0, 1])
})

test('a newer opening wins over one still asking whether the document may be left', async () => {
  await session.openFile(await file('a.pdf'), ports())
  let release = () => {}, asked = 0
  session.guard({ mayLeave: () => ++asked === 1 ? new Promise<boolean>(resolve => { release = () => resolve(true) }) : Promise.resolve(true) })
  const slow = session.openFile(await file('slow.pdf'), ports())
  const fast = session.openFile(await file('fast.pdf'), ports())
  release()
  expect(await fast).toBe(true)
  expect(await slow).toBe(false)
  expect(asked).toBe(1)
  expect(session.draft?.name).toBe('fast.pdf')
})

test('the lock holds until the last opening is done', async () => {
  gated = true
  const first = session.openFile(await file('a.pdf'), ports())
  await gate()
  expect(session.running('opening')).toBe(true)
  const second = session.openFile(await file('b.pdf'), ports())
  await gate(2)
  gates[0].pass()
  await first
  expect(session.running('opening')).toBe(true)
  gates[1].pass()
  await second
  expect(session.running('opening')).toBe(false)
})

test('cancelling a hanging opening ends it at once: the shown document stays and nothing is left behind (Claude r3 3)', async () => {
  const signals: AbortSignal[] = []
  session = new DocumentSession(store, async (_name, _bytes, signal) => {
    signals.push(signal!)
    await new Promise<void>(pass => { gates.push({ pass, fail: () => undefined }) })
    const next = handle()
    handles.push(next)
    return next
  })
  const opened = session.openFile(await file('a.pdf'), ports())
  ;(await gate()).pass()
  expect(await opened).toBe(true)
  const first = session.pdf
  const hanging = session.openFile(await file('b.pdf'), ports())
  await gate(2)
  expect(session.running('opening')).toBe(true)
  session.cancelOpening()
  expect(await hanging).toBe(false)
  expect(signals[1].aborted).toBe(true)
  expect(session.running('opening')).toBe(false)
  expect(session.pdf).toBe(first)
  expect(session.draft?.name).toBe('a.pdf')
  // The work that was cut off arrives late: its document is released, not shown.
  gates[1].pass()
  await flush()
  expect(session.pdf).toBe(first)
  expect(handles.at(-1)!.destroy).toHaveBeenCalledOnce()
  expect(handles[0].destroy).not.toHaveBeenCalled()
  // Nothing to cancel: a later opening is not affected.
  session.cancelOpening()
  const next = session.openFile(await file('c.pdf'), ports())
  ;(await gate(3)).pass()
  expect(await next).toBe(true)
  expect(session.draft?.name).toBe('c.pdf')
})

test('a failed opening keeps the open document and reports the problem', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const before = session.draft
  await expect(session.openFile(new File([new Uint8Array([1, 2, 3])], 'kaputt.pdf'), ports())).rejects.toThrow()
  expect(session.draft).toBe(before)
  expect(session.busy).toBe(false)
})

test('a failure of an outdated opening is not reported', async () => {
  gated = true
  const old = session.openFile(await file('a.pdf'), ports())
  const late = await gate()
  gated = false
  await session.openFile(await file('b.pdf'), ports())
  late.fail(new Error('zu spät'))
  expect(await old).toBe(false)
})

test('the signal comes once the new document is in the store, so its holders see it', async () => {
  const seen: unknown[] = []
  session.onDocument(() => seen.push([session.draft?.name, store.state.pages?.length]))
  await session.openFile(await file('a.pdf'), ports())
  expect(seen).toEqual([['a.pdf', 2]])
})

test('an activity notices when the document or its state moved on', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const page = store.state.pages![0].id
  const edited = session.begin('redacting')
  expect(session.busy).toBe(true)
  expect(edited.sameState()).toBe(true)
  store.dispatch(addOverlay(box(page)))
  expect(edited.sameState()).toBe(false)
  expect(edited.sameDocument()).toBe(true)
  edited.finish()
  expect(session.busy).toBe(false)
  const replaced = session.watch()
  await session.openFile(await file('b.pdf'), ports())
  expect(replaced.sameDocument()).toBe(false)
  expect(replaced.sameState()).toBe(false)
})

test('a page change makes the view stale until the viewer shows it', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const [first, second] = store.state.pages!
  store.dispatch(movePage(store.state, second.id, 0))
  expect(session.pagesStale).toBe(true)
  const shown = session.pdf
  session.refreshPages(problem => { throw problem })
  await vi.waitFor(() => expect(session.pagesStale).toBe(false))
  expect(session.pdf).not.toBe(shown)
  expect(handles[0].destroy).toHaveBeenCalledOnce()
  expect(store.state.pages![1].id).toBe(first.id)
})

test('an abandoned page rebuild does not reach the viewer', async () => {
  await session.openFile(await file('a.pdf'), ports())
  store.dispatch(movePage(store.state, store.state.pages![1].id, 0))
  const shown = session.pdf
  session.refreshPages(() => undefined)()
  await vi.waitFor(() => expect(handles).toHaveLength(2))
  await flush()
  expect(session.pdf).toBe(shown)
  expect(handles[1].destroy).toHaveBeenCalledOnce()
  expect(session.pagesStale).toBe(true)
})

describe('T36: free for what arrived meanwhile', () => {
  test('a page rebuild alone (after a pasted PDF) is not free either', async () => {
    await session.openFile(await file('a.pdf'), ports())
    store.dispatch(movePage(store.state, store.state.pages![1].id, 0))
    expect(session.free).toBe(false)
    const watch = session.watch()
    gated = true
    session.refreshPages(() => undefined)
    ;(await gate()).pass()
    await session.whenFree()
    // Drawing the pages anew swaps the view, not the document.
    expect(watch.sameDocument()).toBe(true)
  })

  test('free once no export or redaction runs and the pages are drawn; whenFree waits for that', async () => {
    await session.openFile(await file('a.pdf'), ports())
    expect(session.free).toBe(true)
    await session.whenFree()
    const exporting = session.begin('exporting')
    expect(session.free).toBe(false)
    let freed = false
    const waiting = session.whenFree().then(() => { freed = true })
    await flush()
    expect(freed).toBe(false)
    // The redaction's pages are drawn anew after it: still not free while they build.
    store.dispatch(movePage(store.state, store.state.pages![1].id, 0))
    gated = true
    session.refreshPages(() => undefined)
    exporting.finish()
    await flush()
    expect(freed).toBe(false)
    ;(await gate()).pass()
    await waiting
    expect(session.free).toBe(true)
  })
})

describe('T35.2: the page view as one state', () => {
  const locks = (pages: 'shown' | 'building' | 'failed') => ({ pages, pendingPageChange: null, redactionsPending: false, pagesOpen: false, hasPages: true, lifted: false })

  test('a failed rebuild is said, keeps undo available and is tried again on request', async () => {
    await session.openFile(await file('a.pdf'), ports())
    store.dispatch(movePage(store.state, store.state.pages![1].id, 0))
    expect(session.pageView.kind).toBe('building')
    gated = true
    const problems: unknown[] = []
    session.refreshPages(problem => problems.push(problem))
    ;(await gate()).fail(new Error('kaputt'))
    await vi.waitFor(() => expect(session.pageView.kind).toBe('failed'))
    expect(problems).toHaveLength(1)
    expect(lockReason(locks(session.pageView.kind), 'history')).toBeNull()
    expect(lockReason(locks(session.pageView.kind), 'tools')).toEqual(msg('lock.pagesFailed'))
    session.retryPages()
    expect(session.pageView.kind).toBe('building')
    ;(await gate(2)).pass()
    await vi.waitFor(() => expect(session.pageView.kind).toBe('shown'))
  })

  test('undo after a failed rebuild shows the pages from before it again', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const before = store.state.pages!.map(page => page.id)
    store.dispatch(movePage(store.state, store.state.pages![1].id, 0))
    gated = true
    session.refreshPages(() => undefined)
    ;(await gate()).fail(new Error('kaputt'))
    await vi.waitFor(() => expect(session.pageView.kind).toBe('failed'))
    store.undo()
    gated = false
    session.refreshPages(() => undefined)
    await vi.waitFor(() => expect(session.pageView.kind).toBe('shown'))
    expect(store.state.pages!.map(page => page.id)).toEqual(before)
  })

  test('a retry overtaken by undo never shows its pages: the view follows the store (review T35)', async () => {
    await session.openFile(await file('a.pdf'), ports())
    store.dispatch(movePage(store.state, store.state.pages![1].id, 0))
    gated = true
    session.refreshPages(() => undefined)
    ;(await gate()).fail(new Error('kaputt'))
    await vi.waitFor(() => expect(session.pageView.kind).toBe('failed'))
    session.retryPages()
    const retry = await gate(2)
    const shown = session.pdf
    store.undo()
    retry.pass()
    await flush()
    expect(session.pdf).toBe(shown)
    expect(session.pageView.kind).toBe('building')
  })

  test('a rebuild that is abandoned for a newer page state does not count as failed', async () => {
    await session.openFile(await file('a.pdf'), ports())
    store.dispatch(movePage(store.state, store.state.pages![1].id, 0))
    gated = true
    const stop = session.refreshPages(() => undefined)
    const first = await gate()
    stop()
    first.fail(new Error('kaputt'))
    await flush()
    expect(session.pageView.kind).toBe('building')
  })
})

test('a change applied with its view keeps the old pages on screen until the new view is ready, then swaps both at once', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const [first, second] = store.state.pages!, shown = session.pdf, version = store.getVersion()
  const applying = session.applyWithView(movePage(store.state, second.id, 0), () => true)
  expect(store.getVersion()).toBe(version)
  expect(session.pdf).toBe(shown)
  await applying
  expect(store.state.pages!.map(page => page.id)).toEqual([second.id, first.id])
  expect(session.pdf).not.toBe(shown)
  expect(session.pagesStale).toBe(false)
  expect(handles[0].destroy).toHaveBeenCalledOnce()
})

test('a change whose moment passed while its view was built is not applied', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const shown = session.pdf, pages = store.state.pages
  await expect(session.applyWithView(movePage(store.state, pages![1].id, 0), () => false)).rejects.toThrow(/geändert/)
  expect(store.state.pages).toBe(pages)
  expect(session.pdf).toBe(shown)
  expect(handles[1].destroy).toHaveBeenCalledOnce()
})

test('a failed delete keeps the same draft and saves it again', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const running = session.watch(), draft = session.draft
  const calls: string[] = []
  await expect(session.deleteDraft({
    pauseSaving: () => calls.push('pause'),
    remove: async () => {
      calls.push('remove')
      expect(session.draft).toBeNull()
      expect(session.activeDraftId).toBe(draft!.id)
      throw new Error('voll')
    },
    save: () => calls.push(`save:${session.draft === draft}`),
  })).rejects.toThrow('voll')
  expect(calls).toEqual(['pause', 'remove', 'save:true'])
  expect(session.draft).toBe(draft)
  expect(running.sameDocument()).toBe(false)
})

test('a conflict copy saved while the open draft is being deleted is the draft that stays when the deletion fails', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const draft = session.draft!
  await expect(session.deleteDraft({
    pauseSaving: () => undefined,
    remove: async () => {
      // The save that was in flight found the draft changed in another tab and went on under a new id.
      session.moveDraft(draft, 'kopie')
      throw new Error('anders')
    },
    save: () => undefined,
  })).rejects.toThrow('anders')
  expect(session.draft).toBe(draft)
  expect([draft.id, session.activeDraftId]).toEqual(['kopie', 'kopie'])
})

test('a successful delete closes the document', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const shown = handles[0]
  await session.deleteDraft({ pauseSaving: () => undefined, remove: async () => undefined, save: () => { throw new Error('not expected') } })
  expect([session.pdf, session.draft, session.activeDraftId, session.original]).toEqual([null, null, null, null])
  expect(store.state.pages).toBeUndefined()
  expect(shown.destroy).toHaveBeenCalledOnce()
})

test('a snapshot copies the state and needs an open document', async () => {
  expect(() => session.snapshot()).toThrow()
  await session.openFile(await file('a.pdf'), ports())
  const taken = session.snapshot()
  store.dispatch(addOverlay(box(store.state.pages![0].id)))
  expect(taken.state.overlays).toHaveLength(0)
  expect(taken.original.byteLength).toBe(session.original!.byteLength)
})

test('opening a draft reports a missing one and an outdated one', async () => {
  const draftPorts = (read: DraftPorts['read']): DraftPorts => ({ read })
  expect(await session.openDraft('weg', draftPorts(async () => null))).toBe('missing')
  expect(session.loadingDraftId).toBeNull()
  const bytes = await pdfBytes()
  const record: DraftRecord = { id: 'd', name: 'd.pdf', createdAt: 1, updatedAt: 2, overlays: [], pages: await inspectPages(bytes, 'd.pdf'), pageSources: [], pdfBytes: bytes.slice().buffer as ArrayBuffer }
  const opening = session.openDraft('d', draftPorts(async () => record))
  expect(session.loadingDraftId).toBe('d')
  expect(await opening).toBe('opened')
  expect(session.activeDraftId).toBe('d')
  let release: (record: DraftRecord) => void = () => {}
  const old = session.openDraft('d', draftPorts(() => new Promise(resolve => { release = resolve })))
  await session.openFile(await file('a.pdf'), ports())
  release(record)
  expect(await old).toBe('outdated')
  expect(session.draft?.name).toBe('a.pdf')
})

test('a draft read from the vault that is locked or reset (another tab) before it shows does not show; its view is released (Codex 3, Gemini 15)', async () => {
  const bytes = await pdfBytes()
  const record: DraftRecord = { id: 'd', name: 'd.pdf', createdAt: 1, updatedAt: 2, overlays: [], pages: await inspectPages(bytes, 'd.pdf'), pageSources: [], pdfBytes: bytes.slice().buffer as ArrayBuffer }
  let unlocked = true
  gated = true
  const opening = session.openDraft('d', { read: async () => record, still: () => unlocked })
  const loading = await gate()
  unlocked = false
  loading.pass()
  expect(await opening).toBe('outdated')
  expect(session.pdf).toBeNull()
  expect(session.draft).toBeNull()
  expect(store.state.pages).toBeUndefined()
  expect(handles[0].destroy).toHaveBeenCalledOnce()
  expect(session.loadingDraftId).toBeNull()
})

test('a draft whose read fails because the vault was locked meanwhile is outdated, not a failure (Gemini 3)', async () => {
  let unlocked = true
  const read = async () => { unlocked = false; throw new Error('vault closed') }
  expect(await session.openDraft('d', { read, still: () => unlocked })).toBe('outdated')
  expect(session.loadingDraftId).toBeNull()
})

test('a restored draft knows the pages as the file had them, so turning or removing one counts as a change (T26.14)', async () => {
  const bytes = await pdfBytes(3), pages = await inspectPages(bytes, 'd.pdf')
  const record: DraftRecord = { id: 'd', name: 'd.pdf', createdAt: 1, updatedAt: 2, overlays: [], pages: [{ ...pages[0], rotation: 90 }, pages[1]], pageSources: [], pdfBytes: bytes.slice().buffer as ArrayBuffer }
  expect(await session.openDraft('d', { read: async () => record })).toBe('opened')
  expect(session.draft?.asOpened?.map(page => page.rotation)).toEqual([0, 0, 0])
  expect(exportChange(store.state, store.canUndo)).toBe('unchanged')
  expect(exportChange(store.state, store.canUndo, session.draft?.asOpened)).toBe('edited')
  await session.openFile(await file('a.pdf'), ports())
  expect(exportChange(store.state, store.canUndo, session.draft?.asOpened)).toBe('unchanged')
})

test('a draft stays closed when the current document may not be left (its save failed and the person kept it)', async () => {
  await session.openFile(await file('a.pdf'), ports())
  const before = session.draft
  const read = vi.fn(async () => null)
  session.guard({ mayLeave: async () => false })
  expect(await session.openDraft('d', { read })).toBe('kept')
  expect(read).not.toHaveBeenCalled()
  expect(session.draft).toBe(before)
  expect(session.loadingDraftId).toBeNull()
})

test('after disposal nothing publishes, and the document is released', async () => {
  await session.openFile(await file('a.pdf'), ports())
  gated = true
  const opening = session.openFile(await file('b.pdf'), ports())
  const late = await gate()
  session.dispose()
  late.pass()
  expect(await opening).toBe(false)
  expect(handles[0].destroy).toHaveBeenCalledOnce()
  expect(session.draft?.name).toBe('a.pdf')
})

test('a file that is no PDF says so, without guessing at other causes', async () => {
  await expect(session.openFile(new File([new TextEncoder().encode('Hallo')], 'brief.pdf'), ports()))
    .rejects.toMatchObject({ reason: msg('pages.notPdf') })
  await expect(session.openFile(new File([new TextEncoder().encode('%PDF-1.7 kaputt')], 'kaputt.pdf'), ports()))
    .rejects.toMatchObject({ reason: msg('pages.pdfDamaged') })
})

describe('Dokument wechseln (T34.1)', () => {
  /** A Text ändern session with open drafts: asks like finishing; its drafts go only when the next document takes over. */
  function fakeSourceText(answer: boolean) {
    const fake = {
      drafts: ['p1:absatz'], asked: [] as LeaveReason[],
      async mayLeave(why: LeaveReason) {
        fake.asked.push(why)
        return answer
      },
    }
    session.guard(fake)
    session.onDocument(() => { fake.drafts = [] })
    return fake
  }
  const takeovers = () => {
    const seen = { count: 0 }
    session.onDocument(() => { seen.count += 1 })
    return seen
  }
  const deletePorts = { pauseSaving: () => undefined, remove: async () => undefined, save: () => undefined }

  test('opening with open drafts asks; cancel keeps the document, the drafts and everything running', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const sourceText = fakeSourceText(false), seen = takeovers(), running = session.watch(), shown = session.draft
    expect(await session.openFile(await file('b.pdf'), ports())).toBe(false)
    expect(sourceText.asked).toEqual(['switch'])
    expect(sourceText.drafts).toEqual(['p1:absatz'])
    expect(session.draft).toBe(shown)
    expect(running.sameDocument()).toBe(true)
    expect(seen.count).toBe(0)
    expect(session.busy).toBe(false)
    expect(handles).toHaveLength(1)
  })

  test('Verwerfen opens the file, and the session is empty', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const sourceText = fakeSourceText(true), seen = takeovers()
    expect(await session.openFile(await file('b.pdf'), ports())).toBe(true)
    expect(sourceText.drafts).toEqual([])
    expect(session.draft?.name).toBe('b.pdf')
    expect(seen.count).toBe(1)
  })

  test('Verwerfen in Text ändern, then a no from saving: nothing is lost, the drafts stay (E1)', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const sourceText = fakeSourceText(true), seen = takeovers(), shown = session.draft
    session.guard({ mayLeave: async () => false })
    expect(await session.openFile(await file('b.pdf'), ports())).toBe(false)
    expect(sourceText.drafts).toEqual(['p1:absatz'])
    expect(session.draft).toBe(shown)
    expect(seen.count).toBe(0)
  })

  test('two quick choices: one question only, and the later choice replaces the earlier one', async () => {
    await session.openFile(await file('a.pdf'), ports())
    let questions = 0, answer!: (yes: boolean) => void
    session.guard({ mayLeave: () => { questions += 1; return new Promise<boolean>(done => { answer = done }) } })
    const seen = takeovers()
    const first = session.openFile(await file('b.pdf'), ports())
    const second = session.openFile(await file('c.pdf'), ports())
    await Promise.resolve()
    expect(questions).toBe(1)
    answer(true)
    expect(await first).toBe(false)
    expect(await second).toBe(true)
    expect(questions).toBe(1)
    expect(session.draft?.name).toBe('c.pdf')
    expect(seen.count).toBe(1)
    expect(session.busy).toBe(false)
  })

  test('a holder that fails while asked: the shown document stays and the error says it could not be left', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const shown = session.draft, seen = takeovers(), running = session.watch()
    session.guard({ mayLeave: async () => { throw new Error('IndexedDB weg') } })
    await expect(session.openFile(await file('b.pdf'), ports())).rejects.toBeInstanceOf(LeaveFailedError)
    await expect(session.openDraft('x', { read: async () => null })).rejects.toBeInstanceOf(LeaveFailedError)
    expect(session.draft).toBe(shown)
    expect(running.sameDocument()).toBe(true)
    expect(seen.count).toBe(0)
    expect(session.busy).toBe(false)
  })

  test('a draft from „Zuletzt bearbeitet“ asks the same, and cancel keeps the shown one', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const sourceText = fakeSourceText(false), read = vi.fn(async () => null)
    expect(await session.openDraft('d', { read })).toBe('kept')
    expect(sourceText.asked).toEqual(['switch'])
    expect(read).not.toHaveBeenCalled()
    expect(session.draft?.name).toBe('a.pdf')
  })

  test('deleting the shown document asks first; cancel keeps it and nothing is removed', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const sourceText = fakeSourceText(false), remove = vi.fn(async () => undefined)
    expect(await session.deleteDraft({ ...deletePorts, remove })).toBe(false)
    expect(sourceText.asked).toEqual(['delete'])
    expect(remove).not.toHaveBeenCalled()
    expect(session.draft?.name).toBe('a.pdf')
  })

  test('Verwerfen in Text ändern, then the opening fails, is cancelled or another holder says no: the drafts are kept with the document again (Codex 4)', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const sourceText = new SourceTextSession(store, { original: () => null, now: () => 0, documents: session })
    const screen: SessionScreen = {
      worker: {} as SessionScreen['worker'], beforeFinish: async () => undefined, close: () => undefined, confirm: async () => true,
      openDraft: () => undefined, showPage: () => undefined,
    }
    sourceText.open(store.state.pages![0].id, screen)
    sourceText.edit('p1\u0001absatz', 'Offen', 'Alt', { start: 0, end: 0 })
    const kept = { 'p1\u0001absatz': 'Offen' }
    // The opening fails after leaving was agreed.
    expect(await session.openFile(new File([new Uint8Array([1, 2, 3])], 'kaputt.pdf'), ports()).catch(() => false)).toBe(false)
    expect(sourceText.keptDrafts).toEqual(kept)
    // A draft from the list that is missing.
    expect(await session.openDraft('weg', { read: async () => null })).toBe('missing')
    expect(sourceText.keptDrafts).toEqual(kept)
    // Another holder says no after Text ändern agreed.
    const stop = session.guard({ mayLeave: async () => false })
    expect(await session.openFile(await file('b.pdf'), ports())).toBe(false)
    expect(sourceText.keptDrafts).toEqual(kept)
    stop()
    // Deleting fails.
    expect(await session.deleteDraft({ ...deletePorts, remove: async () => { throw new Error('nicht gelöscht') } }).catch(() => false)).toBe(false)
    expect(sourceText.keptDrafts).toEqual(kept)
    // The next document takes over: now they are gone.
    expect(await session.openFile(await file('b.pdf'), ports())).toBe(true)
    expect(sourceText.state.drafts.drafts).toEqual({})
  })

  test('the holders answer in turn: the first no ends the asking', async () => {
    await session.openFile(await file('a.pdf'), ports())
    const asked: string[] = []
    session.guard({ mayLeave: async () => { asked.push('Text ändern'); return false } })
    session.guard({ mayLeave: async () => { asked.push('Speichern'); return true } })
    expect(await session.openFile(await file('b.pdf'), ports())).toBe(false)
    expect(asked).toEqual(['Text ändern'])
  })

  test('with no document open nobody is asked', async () => {
    const sourceText = fakeSourceText(false)
    expect(await session.openFile(await file('a.pdf'), ports())).toBe(true)
    expect(sourceText.asked).toEqual([])
  })

  test('deleting and then opening resets the tool, the ready signature and the lifted foil', async () => {
    const views = new EditorViews()
    const mode = new EditorMode({
      views, facts: () => ({ document: true, busy: false, pages: 'shown', lifted: false, redactionsPending: false, hasPages: true }),
      select: () => undefined, pageInView: () => ({ index: 0 }), holdTextSelection: () => null, savedSignature: () => true,
      pickImage: () => undefined, leaveSourceText: async () => true, settings: { loadRecent: () => null, saveRecent: () => undefined },
      now: () => 0, documents: session,
    })
    const lift = new FoilLift(async () => handle(), session)
    await session.openFile(await file('a.pdf'), ports())
    mode.armSignature({ aspect: 3 } as Signature)
    views.openSearch(0)
    lift.lift(store.state.pages, session.pdf)
    expect([mode.state.tool, isLifted(lift.state)]).toEqual(['signature', true])
    expect(await session.deleteDraft(deletePorts)).toBe(true)
    expect([mode.state.tool, mode.state.signature, isLifted(lift.state), views.searchOpen]).toEqual(['select', null, false, false])
    mode.command('redact', 'pointer')
    await session.openFile(await file('b.pdf'), ports())
    expect(mode.state.tool).toBe('select')
  })
})
