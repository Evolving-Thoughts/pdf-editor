import { describe, expect, test } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import type { PendingPageChange } from '../../src/core/locks'
import { rotatePages, type DocumentPage } from '../../src/core/pages'
import type { PreflightReport } from '../../src/core/pdf/preflight'
import { msg, say } from '../../src/i18n'
import { PagesSession, type PagesOutcome, type PagesScreen, type PreparedPages, type PreviewDocument } from '../../src/core/pagesSession'

const page = (id: string, sourceIndex: number): DocumentPage =>
  ({ id, name: id, sourceId: 'original', sourceIndex, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }) as DocumentPage
const CLEAN: PreflightReport = { rebuilt: false, assessments: [], textIssues: [], xmpDropped: false }
const settled = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

/** A promise the test answers or fails when it wants. */
function deferred<T>() {
  let answer!: (value: T) => void, fail!: (problem: unknown) => void
  const promise = new Promise<T>((resolve, reject) => { answer = resolve; fail = reject })
  return { promise, answer, fail }
}

function setup() {
  const store = new EditorStore()
  store.restore({ overlays: [], pages: [page('p1', 0), page('p2', 1)], pageSources: [] })
  const asked = { a4: [] as ReturnType<typeof deferred<PreparedPages>>[], preview: [] as ReturnType<typeof deferred<PreviewDocument>>[], preflight: [] as ReturnType<typeof deferred<PreflightReport>>[], extract: [] as ReturnType<typeof deferred<Uint8Array>>[], insert: [] as ReturnType<typeof deferred<PreparedPages>>[] }
  const ask = <T,>(list: ReturnType<typeof deferred<T>>[]) => { const d = deferred<T>(); list.push(d); return d.promise }
  const session = new PagesSession(store, {
    normalizeA4: () => ask(asked.a4),
    loadPreview: () => ask(asked.preview),
    preflight: () => ask(asked.preflight),
    extract: () => ask(asked.extract),
    importPages: () => ask(asked.insert),
    originalBytes: 0,
  })
  const told: PagesOutcome[] = [], pending: (PendingPageChange | null)[] = [], downloads: (readonly string[])[] = []
  const screen: PagesScreen = {
    snapshot: () => ({ original: new ArrayBuffer(0), state: store.state }),
    download: (_bytes, ids) => { downloads.push(ids) },
    pending: change => { pending.push(change) },
    told: outcome => { told.push(outcome) },
  }
  session.attach(screen)
  const change = () => store.dispatch(rotatePages(store.state, ['p1'], true))
  const preview = () => { let destroyed = 0; return { doc: { destroy: async () => { destroyed++ } }, destroyed: () => destroyed } }
  const prepared = (id = 'n1'): PreparedPages => ({ pages: [page(id, 0)], source: { id: 's-' + id, bytes: new ArrayBuffer(4) }, overlays: [] })
  return { store, session, asked, told, pending, downloads, screen, change, preview, prepared }
}

describe('the page manager session (T33.5)', () => {
  test('a cancelled A4 preparation: its late answer is dropped and nothing is said about it', async () => {
    const { session, asked, told } = setup()
    void session.openA4()
    expect(session.state).toEqual({ kind: 'a4', step: 'preparing' })
    session.cancel()
    asked.a4[0].answer({ pages: [page('a', 0)], source: { id: 's', bytes: new ArrayBuffer(2) }, overlays: [] })
    await settled()
    expect(session.state).toEqual({ kind: 'free' })
    expect(asked.preview).toHaveLength(0)
    expect(told).toEqual([{ kind: 'cancelled', what: 'a4', byKey: false }])
  })

  test('an A4 preview whose document changed meanwhile is refused, and its preview document let go', async () => {
    const { session, asked, told, change, preview } = setup()
    void session.openA4()
    asked.a4[0].answer({ pages: [page('a', 0)], source: { id: 's', bytes: new ArrayBuffer(2) }, overlays: [] })
    await settled()
    change()
    const shown = preview()
    asked.preview[0].answer(shown.doc)
    await settled()
    expect(session.state).toEqual({ kind: 'free' })
    expect(shown.destroyed()).toBe(1)
    expect(told).toEqual([{ kind: 'changed', what: 'a4' }])
  })

  test('applying an A4 preview after the document changed refuses; applying a current one replaces the pages', async () => {
    const { store, session, asked, told, change, preview, prepared } = setup()
    const open = async () => {
      void session.openA4()
      asked.a4.at(-1)!.answer(prepared('a4'))
      await settled()
      asked.preview.at(-1)!.answer(preview().doc)
      await settled()
    }
    await open()
    expect(told.at(-1)).toEqual({ kind: 'ready', what: 'a4' })
    change()
    session.applyA4()
    expect(told.at(-1)).toEqual({ kind: 'changed', what: 'a4' })
    expect(store.state.pages!.map(p => p.id)).toEqual(['p1', 'p2'])
    await open()
    session.applyA4()
    expect(told.at(-1)).toEqual({ kind: 'done', what: 'a4', count: 1 })
    expect(store.state.pages!.map(p => p.id)).toEqual(['a4'])
  })

  test('inserting is refused when the document changed while the pages were made: the same rule as everywhere', async () => {
    const { store, session, asked, told, change, prepared } = setup()
    const inserted = session.insert({ kind: 'text', text: 'Hallo' }, 1)
    expect(session.state).toEqual({ kind: 'insert', step: 'working' })
    change()
    asked.insert[0].answer(prepared())
    expect(await inserted).toBe(false)
    expect(told).toEqual([{ kind: 'changed', what: 'insert' }])
    expect(store.state.pages!.map(p => p.id)).toEqual(['p1', 'p2'])
    const again = session.insert({ kind: 'text', text: 'Hallo' }, 1)
    asked.insert[1].answer(prepared())
    expect(await again).toBe(true)
    expect(store.state.pages!.map(p => p.id)).toEqual(['p1', 'n1', 'p2'])
    expect(told.at(-1)).toEqual({ kind: 'done', what: 'insert', count: 1, first: 'n1' })
    expect(store.canUndo).toBe(true)
  })

  test('cancelling during the check before extracting: no question, no download', async () => {
    const { session, asked, told, downloads } = setup()
    void session.extract(['p1'])
    expect(session.state).toMatchObject({ kind: 'extract', step: 'checking' })
    session.cancel()
    asked.preflight[0].answer(CLEAN)
    await settled()
    expect(asked.extract).toHaveLength(0)
    expect(downloads).toEqual([])
    expect(told).toEqual([{ kind: 'cancelled', what: 'extract', byKey: false }])
  })

  test('a clean check saves at once; an incomplete one asks first, and saving after a change refuses', async () => {
    const { session, asked, told, downloads, change } = setup()
    void session.extract(['p2'])
    asked.preflight[0].answer(CLEAN)
    await settled()
    expect(session.state).toMatchObject({ kind: 'extract', step: 'saving', ids: ['p2'] })
    asked.extract[0].answer(new Uint8Array(3))
    await settled()
    expect(downloads).toEqual([['p2']])
    expect(told.at(-1)).toEqual({ kind: 'done', what: 'extract', count: 1 })

    void session.extract(['p1'])
    asked.preflight[1].fail(new Error('Worker weg'))
    await settled()
    expect(session.state).toMatchObject({ kind: 'extract', step: 'confirm', ids: ['p1'] })
    change()
    await session.confirmExtract()
    expect(told.at(-1)).toEqual({ kind: 'changed', what: 'extract' })
    expect(asked.extract).toHaveLength(1)
  })

  test('extracting a redacted page follows the export clearance: residue and cut areas are asked first, never just saved', async () => {
    const { store, session, asked, downloads } = setup()
    const redacted = { ...page('p1', 0), redacted: true, cut: 2 }
    store.restore({ overlays: [], pages: [redacted, page('p2', 1)], pageSources: [] })
    void session.extract(['p1'])
    asked.preflight[0].answer({ ...CLEAN, redaction: { checked: [0], residue: [0], raster: [] } })
    await settled()
    expect(session.state).toMatchObject({ kind: 'extract', step: 'confirm', ids: ['p1'] })
    const messages = (session.state as { messages: readonly Parameters<typeof say>[0][] }).messages.map(m => say(m))
    expect(messages.some(m => /Seite 1/.test(m) && /geschwärzt|Bereich/.test(m))).toBe(true)
    expect(messages).toHaveLength(2)
    expect(asked.extract).toHaveLength(0)
    expect(downloads).toEqual([])
    // Only the chosen pages count: extracting the clean page asks nothing.
    session.cancel()
    void session.extract(['p2'])
    asked.preflight[1].answer({ ...CLEAN, redaction: null })
    await settled()
    expect(session.state).toMatchObject({ kind: 'extract', step: 'saving', ids: ['p2'] })
  })

  test('pending redactions (an applied one undone in the page manager) are refused before any check, like the export (Codex r4 1)', async () => {
    const { store, session, asked, told, downloads } = setup()
    store.restore({ overlays: [], pages: [page('p1', 0), page('p2', 1)], pageSources: [], redactions: [{ id: 'r', pageId: 'p1', x: 1, y: 1, width: 20, height: 20, fill: 'black', origin: 'drawn' }] })
    await session.extract(['p2'])
    expect(asked.preflight).toHaveLength(0)
    expect(told.at(-1)).toMatchObject({ kind: 'rejected' })
    expect(say((told.at(-1) as { reason: Parameters<typeof say>[0] }).reason)).toBe(say(msg('export.redactionsPending')))
    expect(downloads).toEqual([])
  })

  test('a failed check before extracting still names the known cut areas of the chosen pages (Codex r4 2)', async () => {
    const { store, session, asked } = setup()
    store.restore({ overlays: [], pages: [{ ...page('p1', 0), redacted: true, cut: 2 }, page('p2', 1)], pageSources: [] })
    void session.extract(['p1'])
    asked.preflight[0].fail(new Error('Worker weg'))
    await settled()
    const messages = (session.state as { messages: readonly Parameters<typeof say>[0][] }).messages.map(m => say(m))
    expect(messages).toHaveLength(2)
    expect(messages.some(m => /Seite 1/.test(m))).toBe(true)
  })

  test('a page that is gone by the time extracting starts fails the run and leaves the manager free, not stuck in checking (Codex r5 3)', async () => {
    const { store, session, asked, told } = setup()
    store.restore({ overlays: [], pages: [page('p1', 0)], pageSources: [] })
    await session.extract(['gone']).catch(() => undefined)
    expect(session.state).toEqual({ kind: 'free' })
    expect(asked.preflight).toHaveLength(0)
    expect(told.at(-1)).toMatchObject({ kind: 'failed', what: 'extract' })
  })

  test('deleting asks first; confirming after the document changed refuses, a current confirm deletes', () => {
    const { store, session, told, change } = setup()
    session.askDelete(['p1'])
    change()
    session.confirmDelete()
    expect(told.at(-1)).toEqual({ kind: 'changed', what: 'delete' })
    expect(store.state.pages).toHaveLength(2)
    session.askDelete(['p1'])
    session.confirmDelete()
    expect(told.at(-1)).toEqual({ kind: 'done', what: 'delete', count: 1 })
    expect(store.state.pages!.map(p => p.id)).toEqual(['p2'])
  })

  test('the running change reaches the app from the state, extract and insert included; locked while one runs', async () => {
    const { session, asked, pending, prepared } = setup()
    session.crop('p1')
    session.askDelete(['p2'])
    expect(session.state.kind).toBe('crop')
    session.cancel()
    void session.extract(['p1'])
    session.cancel()
    const inserting = session.insert({ kind: 'text', text: 'x' }, 0)
    void session.openA4()
    expect(session.state.kind).toBe('insert')
    asked.insert[0].answer(prepared())
    await inserting
    expect(pending).toEqual([null, 'crop', null, 'extract', null, 'insert', null])
  })

  test('Esc says it cancelled by key; an insert that brought no pages is refused before anything is dispatched', async () => {
    const { store, session, asked, told } = setup()
    session.crop('p1')
    session.cancel('key')
    expect(told.at(-1)).toEqual({ kind: 'cancelled', what: 'crop', byKey: true })
    const inserting = session.insert({ kind: 'text', text: 'x' }, 0)
    asked.insert[0].answer({ pages: [], source: { id: 's', bytes: new ArrayBuffer(1) }, overlays: [] })
    expect(await inserting).toBe(false)
    expect(told.at(-1)).toMatchObject({ kind: 'failed', what: 'insert' })
    expect(store.canUndo).toBe(false)
  })

  test('the manager going away drops what runs and frees the app; a late answer changes nothing', async () => {
    const { store, session, asked, told, pending, screen, prepared } = setup()
    const inserting = session.insert({ kind: 'file', file: new File([], 'x.pdf') }, 0)
    session.detach(screen)
    expect(pending.at(-1)).toBeNull()
    asked.insert[0].answer(prepared())
    expect(await inserting).toBe(false)
    expect(store.state.pages).toHaveLength(2)
    expect(told).toEqual([])
  })
})
