import { describe, expect, test } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import type { LeaveGuard } from '../../src/core/documentSwitch'
import type { DocumentPage } from '../../src/core/pages'
import { sayText } from '../../src/i18n'
import { paragraphIdentity } from '../../src/core/sourceText/paragraphFlow'
import {
  EMPTY_ANALYSIS, keyOf, SourceTextSession, type FinishQuestion, type FragmentRequest, type SessionScreen,
} from '../../src/core/sourceText/session'
import type { SourceAnalysis, SourceEdit } from '../../src/core/sourceText/client'
import type { SourceRun, SourceSelection } from '../../src/core/sourceText/sourceTypes'
import type { EditFont, EditModel } from '../../src/core/sourceText/editModel'

const page = (id: string, sourceIndex: number): DocumentPage =>
  ({ id, name: String(sourceIndex + 1), sourceId: 'original', sourceIndex, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 })
const IDENT = paragraphIdentity('Alter Text', 72, 700)
const OTHER = paragraphIdentity('Zweiter Absatz', 72, 600)
const KEY = keyOf('p1', IDENT)
const settled = () => new Promise(resolve => setTimeout(resolve))

type Played<Q, A> = { request: Q; signal: AbortSignal; answer: (answer: A) => void; fail: (problem: Error) => void }
const played = <Q, A>(calls: Played<Q, A>[]) => (request: Q, signal: AbortSignal) => new Promise<A>((answer, fail) => { calls.push({ request, signal, answer, fail }) })

/** The page the checks find their paragraphs on: one model per paragraph, enough to find it again and to edit it. */
const model = (text: string, baseline: number, runId: string) =>
  ({ id: runId, runId, expectedText: text, text, lines: [{ left: 72, baseline }], slots: [], room: 0, leading: 14, space: { own: [] } }) as unknown as EditModel
const PAGE: SourceAnalysis = { ...EMPTY_ANALYSIS, digest: 'd1', blocks: [model('Alter Text', 700, 'r1'), model('Zweiter Absatz', 600, 'r2')] }

/** A played worker: each request waits until the test answers it. With `known`, reading answers at once with PAGE, so a
 *  paragraph check goes straight to its preview, which the test answers (a page) or fails (a reason). */
function playedWorker(known: boolean) {
  const reads: Played<{ bytes: ArrayBuffer; sourceIndex: number }, SourceAnalysis>[] = []
  const calls: Played<{ bytes: ArrayBuffer; edits: readonly SourceEdit[] }, ArrayBuffer>[] = []
  const fragments: Played<{ bytes: ArrayBuffer; edit: SourceEdit }, ArrayBuffer>[] = []
  const searches: Played<{ chars: readonly string[] }, ReadonlyMap<string, EditFont | null>>[] = []
  const read = played(reads), check = played(calls), fragment = played(fragments), search = played(searches)
  const rendered: ArrayBuffer[] = []
  return {
    calls, reads, fragments, searches, rendered,
    inspect: (bytes: ArrayBuffer, sourceIndex: number, signal: AbortSignal) => known ? Promise.resolve(PAGE) : read({ bytes, sourceIndex }, signal),
    preview: (bytes: ArrayBuffer, edit: SourceEdit | readonly SourceEdit[], signal: AbortSignal) =>
      'selection' in edit ? fragment({ bytes, edit }, signal) : check({ bytes, edits: edit }, signal),
    render: async (bytes: ArrayBuffer) => { rendered.push(bytes) },
    glyphs: (_bytes: ArrayBuffer, _selection: SourceSelection, chars: readonly string[], signal: AbortSignal) => search({ chars }, signal),
  }
}

function setupWith(options: { confirm?: boolean; known?: boolean } = {}) {

  const store = new EditorStore()
  store.restore({ overlays: [], pages: [page('p1', 0), page('p2', 1)], pageSources: [] })
  const original = new ArrayBuffer(8)
  const questions: FinishQuestion[] = []
  let now = 0
  const session = new SourceTextSession(store, {
    original: () => original,
    now: () => (now += 5000),
  })
  const worker = playedWorker(options.known ?? true)
  const log = { closed: 0, before: 0, drafts: [] as string[], pages: [] as number[] }
  const screen: SessionScreen = {
    worker,
    beforeFinish: async () => { log.before += 1 },
    close: () => { log.closed += 1; session.detach(screen) },
    confirm: async question => { questions.push(question); return options.confirm ?? true },
    openDraft: key => { log.drafts.push(key) },
    showPage: index => { log.pages.push(index) },
  }
  session.open('p1', screen)
  return { store, session, worker, questions, log, screen }
}

const setup = (options: { confirm?: boolean } = {}) => setupWith(options)
/** A changed fragment (run `runId` on page p1) as the panel hands it to the session. */
const fragmentRequest = (bytes: ArrayBuffer, text = 'Neu', runId = 'r'): FragmentRequest =>
  ({ pageId: 'p1', bytes, sourceIndex: 0, digest: 'd', run: { id: runId, text: 'Alt' } as SourceRun, selection: { runId, from: 0, to: 3, text: 'Alt' }, text })
const FRAGMENT = keyOf('p1', 'r')

describe('a Text ändern session', () => {
  test('typing → check starts on leaving → a new key press aborts it → the next check passes → taking over is one command', async () => {
    const { store, session, worker } = setup()
    session.setActive({ id: KEY, range: { start: 0, end: 0 } })
    session.edit(KEY, 'Neuer Text', 'Alter Text', { start: 10, end: 10 })
    expect(session.status(KEY)).toEqual({ kind: 'draft' })
    session.leave(KEY, 'Neuer Text')
    expect(session.status(KEY)).toEqual({ kind: 'checking' })
    await settled()
    expect(worker.calls[0].request.edits).toEqual([{ selection: { digest: 'd1', runId: 'r1', expectedText: 'Alter Text', scope: 'paragraph' }, replacement: 'Neuer Text', way: {} }])

    session.edit(KEY, 'Neuer Text!', 'Alter Text', { start: 11, end: 11 })
    expect(worker.calls[0].signal.aborted).toBe(true)
    expect(session.status(KEY)).toEqual({ kind: 'draft' })

    session.leave(KEY, 'Neuer Text!')
    await settled()
    expect(worker.calls).toHaveLength(2)
    const newIdent = paragraphIdentity('Neuer Text!', 72, 700)
    const result = new ArrayBuffer(4)
    worker.calls[1].answer(result)
    await settled()
    expect(worker.rendered).toContain(result)
    expect(store.state.pages![0].sourceId).not.toBe('original')
    expect(store.canUndo).toBe(true)
    expect(session.state.drafts.drafts).toEqual({})
    expect(session.state.passed).toEqual({ pageId: 'p1', ident: newIdent })
    expect(session.status(keyOf('p1', newIdent))).toEqual({ kind: 'passed' })
  })

  test('an answer for an older text is never taken over', async () => {
    const { store, session, worker } = setup()
    session.edit(KEY, 'A', 'Alter Text', { start: 1, end: 1 })
    session.leave(KEY, 'A')
    await settled()
    session.edit(KEY, 'AB', 'Alter Text', { start: 2, end: 2 })
    worker.calls[0].answer(new ArrayBuffer(4))
    await settled()
    expect(store.state.pages![0].sourceId).toBe('original')
    expect(session.state.drafts.drafts[KEY]).toBe('AB')
  })

  test('one check at a time, in the order paragraphs were left', async () => {
    const { session, worker } = setup()
    const second = keyOf('p1', OTHER)
    session.edit(KEY, 'Eins', 'Alter Text', { start: 4, end: 4 })
    session.edit(second, 'Zwei', 'Zweiter Absatz', { start: 4, end: 4 })
    session.leave(KEY, 'Eins')
    session.leave(second, 'Zwei')
    await settled()
    expect(worker.calls).toHaveLength(1)
    expect(session.status(second)).toEqual({ kind: 'queued' })
    worker.calls[0].fail(new Error('Zu lang.'))
    await settled()
    expect(session.status(KEY)).toEqual({ kind: 'refused', reason: 'Zu lang.' })
    expect(worker.calls).toHaveLength(2)
    expect(worker.calls[1].request.edits[0]).toMatchObject({ selection: { runId: 'r2' }, replacement: 'Zwei' })
  })

  test('the worker failing refuses the paragraph with its words', async () => {
    const { session, worker } = setup()
    session.edit(KEY, 'X', 'Alter Text', { start: 1, end: 1 })
    session.leave(KEY, 'X')
    await settled()
    worker.calls[0].fail(new Error('Die Schrift fehlt. Es wurde nichts verändert.'))
    await settled()
    expect(session.status(KEY)).toEqual({ kind: 'refused', reason: 'Die Schrift fehlt.' })
  })

  test('undo takes back draft steps first, then the command', async () => {
    const { store, session, worker } = setup()
    const second = keyOf('p1', OTHER)
    session.edit(KEY, 'Neu', 'Alter Text', { start: 3, end: 3 })
    session.leave(KEY, 'Neu')
    await settled()
    worker.calls[0].answer(new ArrayBuffer(4))
    await settled()
    session.edit(second, 'Anders', 'Zweiter Absatz', { start: 6, end: 6 })
    expect(session.historyTarget(false)).toBe('draft')
    session.stepHistory(false)
    expect(session.state.drafts.drafts).toEqual({})
    expect(session.historyTarget(false)).toBe('document')
    session.stepHistory(false)
    expect(store.state.pages![0].sourceId).toBe('original')
    expect(session.historyTarget(true)).toBe('draft')
  })

  test('an unchecked draft keeps the document’s undo from throwing it away', () => {
    const { store, session } = setup()
    store.restore({ overlays: [], pages: [page('p1', 0)], pageSources: [] })
    store.dispatch({ label: 'x', apply() {}, revert() {} })
    session.setFragmentOpen(FRAGMENT)
    expect(session.historyTarget(false)).toBeNull()
    session.setFragmentOpen(null)
    expect(session.historyTarget(false)).toBe('document')
  })

  test('undo of a draft on another page shows that page', () => {
    const { session } = setup()
    const elsewhere = keyOf('p2', OTHER)
    session.edit(elsewhere, 'Seite zwei', 'Zweiter Absatz', { start: 0, end: 0 })
    session.showPage('p1')
    session.stepHistory(false)
    expect(session.state.pageId).toBe('p2')
  })

  test('the page changed under a check: the check is queued again for the new page', async () => {
    const { store, session, worker } = setup()
    session.edit(KEY, 'Neu', 'Alter Text', { start: 0, end: 0 })
    session.leave(KEY, 'Neu')
    await settled()
    store.restore({ overlays: [], pages: [{ ...page('p1', 0), sourceId: 's2' }, page('p2', 1)], pageSources: [{ id: 's2', bytes: new ArrayBuffer(2) }] })
    worker.calls[0].answer(new ArrayBuffer(4))
    await settled()
    expect(worker.calls).toHaveLength(2)
    expect(session.status(KEY)).toEqual({ kind: 'checking' })
  })

  test('drafts whose paragraph is gone are dropped, a running check keeps its draft', () => {
    const { session } = setup()
    const second = keyOf('p1', OTHER)
    session.edit(KEY, 'A', 'Alter Text', { start: 0, end: 0 })
    session.edit(second, 'B', 'Zweiter Absatz', { start: 0, end: 0 })
    session.leave(second, 'B')
    expect(session.dropLost('p1', new Set())).toBe(1)
    expect(Object.keys(session.state.drafts.drafts)).toEqual([second])
  })
})

describe('finishing a session', () => {
  test('with an open draft it asks; kept open, nothing is dropped', async () => {
    const { session, questions, log } = setup({ confirm: false })
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    expect(await session.finish()).toBe(false)
    expect([sayText(questions[0].title), sayText(questions[0].confirmLabel)]).toEqual(['Offene Änderung verwerfen?', 'Verwerfen und beenden'])
    expect(log.closed).toBe(0)
    expect(session.state.phase).toEqual({ kind: 'open' })
    expect(session.state.drafts.drafts[KEY]).toBe('Offen')
  })

  test('confirmed, it closes and starts empty next time', async () => {
    const { session, questions, log } = setup()
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    expect(await session.finish()).toBe(true)
    expect(questions).toHaveLength(1)
    expect(log).toMatchObject({ before: 1, closed: 1 })
    expect(session.state).toMatchObject({ phase: { kind: 'closed' }, drafts: { drafts: {} } })
  })

  test('it waits for a running check before it counts the open drafts', async () => {
    const { session, worker, questions, log } = setup()
    session.edit(KEY, 'Neu', 'Alter Text', { start: 0, end: 0 })
    session.leave(KEY, 'Neu')
    const finished = session.finish()
    await settled()
    await settled()
    expect(session.state.phase).toEqual({ kind: 'finishing' })
    expect(log.closed).toBe(0)
    worker.calls[0].answer(new ArrayBuffer(4))
    expect(await finished).toBe(true)
    expect(questions).toHaveLength(0)
  })

  test('nothing open: it ends without asking; without a panel there is nothing to end', async () => {
    const { session, questions, log, screen } = setup()
    expect(await session.finish()).toBe(true)
    expect(questions).toHaveLength(0)
    expect(log.closed).toBe(1)
    session.detach(screen)
    expect(await session.finish()).toBe(true)
  })

  test('a second finish while the first runs does nothing', async () => {
    const { session, worker } = setup()
    session.edit(KEY, 'Neu', 'Alter Text', { start: 0, end: 0 })
    session.leave(KEY, 'Neu')
    const first = session.finish()
    await settled()
    await settled()
    expect(await session.finish()).toBe(false)
    worker.calls[0].fail(new Error('Nein'))
    await first
  })
})

describe('Dokument wechseln (T34.1)', () => {
  test('with an open draft it asks the question of finishing; kept, the draft stays and the panel stays open', async () => {
    const { session, questions, log } = setup({ confirm: false })
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    expect(await session.mayLeave()).toBe(false)
    expect(sayText(questions[0].title)).toBe('Offene Änderung verwerfen?')
    expect(log).toMatchObject({ before: 1, closed: 0 })
    expect(session.state).toMatchObject({ phase: { kind: 'open' }, drafts: { drafts: { [KEY]: 'Offen' } } })
  })

  test('confirmed, the drafts stay until the next document takes over: a later no or a failed opening loses nothing (E1)', async () => {
    const { session, log } = setup()
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    expect(await session.mayLeave()).toBe(true)
    expect(log.closed).toBe(0)
    expect(session.state).toMatchObject({ phase: { kind: 'open' }, drafts: { drafts: { [KEY]: 'Offen' } } })
  })

  test('open drafts are kept with the document; once leaving without them was agreed to, no more, until typing goes on (Claude 1)', async () => {
    const { session } = setup()
    expect(session.keptDrafts).toEqual({})
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    expect(session.keptDrafts).toEqual({ [KEY]: 'Offen' })
    expect(await session.mayLeave()).toBe(true)
    expect(session.keptDrafts).toBeUndefined()
    session.edit(KEY, 'Offen!', 'Alter Text', { start: 0, end: 0 })
    expect(session.keptDrafts).toEqual({ [KEY]: 'Offen!' })
  })

  test('drafts saved with the document come back when „Text ändern“ opens on it, until a step takes them (Claude 1)', () => {
    const store = new EditorStore()
    let saved: Record<string, string> | undefined = { [KEY]: 'Gespeichert' }
    const session = new SourceTextSession(store, { original: () => null, now: () => 0, restored: () => { const drafts = saved; saved = undefined; return drafts } })
    const screen = { worker: playedWorker(true), beforeFinish: async () => undefined, close: () => undefined, confirm: async () => true, openDraft: () => undefined, showPage: () => undefined }
    session.open('p1', screen)
    expect(session.state.drafts).toEqual({ drafts: { [KEY]: 'Gespeichert' }, active: null })
    expect(session.status(KEY)).toEqual({ kind: 'draft' })
    // Changed in the session, they are its drafts: they end with the panel like any other.
    session.edit(KEY, 'Gespeichert!', 'Alter Text', { start: 0, end: 0 })
    session.detach(screen)
    session.open('p1', screen)
    expect(session.state.drafts.drafts).toEqual({})
  })

  test('restored drafts not touched yet survive the panel being mounted again (StrictMode, another start page) (Claude r3 2)', async () => {
    const store = new EditorStore()
    let saved: Record<string, string> | undefined = { [KEY]: 'Gespeichert' }
    const session = new SourceTextSession(store, { original: () => null, now: () => 0, restored: () => { const drafts = saved; saved = undefined; return drafts } })
    const screen = { worker: playedWorker(true), beforeFinish: async () => undefined, close: () => session.detach(screen), confirm: async () => true, openDraft: () => undefined, showPage: () => undefined }
    session.open('p1', screen)
    session.detach(screen)
    // Closed meanwhile: what saving keeps beside the document is still there.
    expect(session.keptDrafts).toEqual({ [KEY]: 'Gespeichert' })
    session.open('p2', screen)
    expect(session.state.drafts.drafts).toEqual({ [KEY]: 'Gespeichert' })
    // Ended with „Beenden“ after agreeing to let them go: gone for good.
    expect(await session.finish()).toBe(true)
    expect(session.keptDrafts).toBeUndefined()
    session.open('p1', screen)
    expect(session.state.drafts.drafts).toEqual({})
  })

  test('restored drafts do not go to the next document (Claude r3 2)', () => {
    const store = new EditorStore(), signals: (() => void)[] = []
    let saved: Record<string, string> | undefined = { [KEY]: 'Gespeichert' }
    const session = new SourceTextSession(store, { original: () => null, now: () => 0, restored: () => { const drafts = saved; saved = undefined; return drafts },
      documents: { guard: () => () => undefined, onDocument: listener => { signals.push(listener); return () => undefined } } })
    const screen = { worker: playedWorker(true), beforeFinish: async () => undefined, close: () => undefined, confirm: async () => true, openDraft: () => undefined, showPage: () => undefined }
    session.open('p1', screen)
    session.detach(screen)
    signals.forEach(signal => signal())
    expect(session.keptDrafts).toBeUndefined()
    session.open('p1', screen)
    expect(session.state.drafts.drafts).toEqual({})
  })

  test('nothing open or no panel: it lets the document go without asking', async () => {
    const { session, questions, screen } = setup()
    expect(await session.mayLeave()).toBe(true)
    session.detach(screen)
    expect(await session.mayLeave()).toBe(true)
    expect(questions).toHaveLength(0)
  })

  test('it answers the document session itself, and the next document empties it', async () => {
    const guards: LeaveGuard[] = [], signals: (() => void)[] = []
    const store = new EditorStore()
    const session = new SourceTextSession(store, { original: () => null, now: () => 0, documents: {
      guard: guard => { guards.push(guard); return () => undefined },
      onDocument: listener => { signals.push(listener); return () => undefined },
    } })
    expect(guards).toHaveLength(1)
    expect(await guards[0].mayLeave('switch')).toBe(true)
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    signals.forEach(signal => signal())
    expect(session.state.drafts.drafts).toEqual({})
  })
})

describe('the foil and the frame', () => {
  test('open drafts are foil items in document order, with their state', async () => {
    const { session } = setup()
    const later = keyOf('p2', OTHER)
    session.edit(later, 'Zwei', 'Zweiter Absatz', { start: 0, end: 0 })
    session.edit(KEY, 'Eins', 'Alter Text', { start: 0, end: 0 })
    session.setActive({ id: KEY, range: { start: 0, end: 0 } })
    const items = session.foilItems()
    expect(items.map(item => [item.pageIndex, sayText(item.title)])).toEqual([[0, 'Originaltext · wird geändert'], [1, 'Originaltext · offen']])
    expect(session.foilItems()).toBe(items)
    session.leave(later, 'Zwei')
    expect(sayText(session.foilItems()[1].title)).toBe('Originaltext · wird geprüft')
  })

  test('the page rail and the foil list reach the panel through the session', () => {
    const { session, log } = setup()
    session.openDraft(KEY)
    session.showPageAt(1)
    expect(log).toMatchObject({ drafts: [KEY], pages: [1] })
  })

  test('discarding from the list is one draft step', () => {
    const { session } = setup()
    session.edit(KEY, 'Eins', 'Alter Text', { start: 0, end: 0 })
    session.discard(KEY)
    expect(session.state.drafts.drafts).toEqual({})
    session.stepHistory(false)
    expect(session.state.drafts.drafts[KEY]).toBe('Eins')
  })
})

describe('reading, the fragment check and the glyph search belong to the session (T32.6)', () => {
  const setup = (options: { confirm?: boolean } = {}) => setupWith({ ...options, known: false })
  const block = (text: string, baseline: number) => ({ id: text, text, lines: [{ left: 72, baseline }] }) as unknown as EditModel
  const reading = (...blocks: EditModel[]): SourceAnalysis => ({ ...EMPTY_ANALYSIS, digest: 'd', blocks, runs: [{ selection: true } as unknown as SourceRun] })

  test('an answer for a page left meanwhile is dropped; the page asked for last is read', async () => {
    const { session, worker } = setup()
    const one = session.bytesOf('p1')!, two = new ArrayBuffer(16)
    session.read('p1', one, 0)
    session.read('p2', two, 1)
    expect(worker.reads[0].signal.aborted).toBe(true)
    worker.reads[0].answer(reading(block('Alter Text', 700)))
    await settled()
    expect(session.state.reading).toBeNull()
    worker.reads[1].answer(reading(block('Zweiter Absatz', 600)))
    await settled()
    expect(session.state.reading).toMatchObject({ pageId: 'p2', bytes: two, problem: null })
    expect(session.state.glyphs.scope).toBe(two)
  })

  test('a page without editable text, and a failed read, say why', async () => {
    const { session, worker } = setup()
    const bytes = session.bytesOf('p1')!
    session.read('p1', bytes, 0)
    worker.reads[0].answer({ ...EMPTY_ANALYSIS })
    await settled()
    expect(session.state.reading?.problem).toEqual({ kind: 'noText' })
    session.read('p1', bytes, 0)
    const problem = new Error('kaputt')
    worker.reads[1].fail(problem)
    await settled()
    expect(session.state.reading).toMatchObject({ analysis: EMPTY_ANALYSIS, problem: { kind: 'failed', problem } })
  })

  test('drafts whose paragraph is gone after the read are dropped, and the panel is told how many', async () => {
    const { session, worker } = setup()
    session.edit(KEY, 'Neu', 'Alter Text', { start: 0, end: 0 })
    session.read('p1', session.bytesOf('p1'), 0)
    worker.reads[0].answer(reading(block('Zweiter Absatz', 600)))
    await settled()
    expect(session.state.drafts.drafts).toEqual({})
    expect(session.state.news.dropped?.count).toBe(1)
  })

  test('a failed read drops no drafts: it says nothing about which paragraphs are gone', async () => {
    const { session, worker } = setup()
    session.edit(KEY, 'Neu', 'Alter Text', { start: 0, end: 0 })
    session.read('p1', session.bytesOf('p1'), 0)
    worker.reads[0].fail(new Error('Zeit abgelaufen'))
    await settled()
    expect(session.state.drafts.drafts[KEY]).toBe('Neu')
    expect(session.state.news.dropped).toBeNull()
  })

  test('a fragment check of an older text is dropped; one that passes is one command', async () => {
    const { session, worker, store } = setup()
    const bytes = session.bytesOf('p1')!
    void session.checkFragment(fragmentRequest(bytes, 'Alt'))
    expect(session.state.fragment.kind).toBe('checking')
    session.editFragment(FRAGMENT)
    expect(worker.fragments[0].signal.aborted).toBe(true)
    expect(session.state.fragment).toEqual({ kind: 'editing' })
    worker.fragments[0].answer(new ArrayBuffer(2))
    await settled()
    expect(store.canUndo).toBe(false)
    const checked = session.checkFragment(fragmentRequest(bytes, 'Neu'))
    worker.fragments[1].answer(new ArrayBuffer(3))
    await checked
    expect(store.canUndo).toBe(true)
    expect(session.state.news.fragmentPassed).toBe(1)
  })

  test('a refused fragment check stays with its problem until the text changes', async () => {
    const { session, worker } = setup()
    const checked = session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    const problem = new Error('passt nicht')
    worker.fragments[0].fail(problem)
    await checked
    expect(session.state.fragment).toEqual({ kind: 'failed', problem, id: FRAGMENT })
    session.editFragment(FRAGMENT)
    expect(session.state.fragment).toEqual({ kind: 'editing' })
  })

  test('glyphs are looked for only on the page read; an answer is kept, a search for another read is dropped', async () => {
    const { session, worker } = setup()
    const bytes = session.bytesOf('p1')!
    session.searchGlyphs('b', ['ß'], { digest: 'd', runId: 'r', expectedText: 'x' })
    expect(worker.searches).toHaveLength(0)
    session.read('p1', bytes, 0)
    worker.reads[0].answer(reading(block('Alter Text', 700)))
    await settled()
    session.searchGlyphs('b', ['ß'], { digest: 'd', runId: 'r', expectedText: 'x' })
    expect(Object.values(session.state.glyphs.items)).toEqual([{ kind: 'searching', run: 1 }])
    worker.searches[0].answer(new Map([['ß', null]]))
    await settled()
    expect(Object.values(session.state.glyphs.items)).toEqual([{ kind: 'absent' }])
  })

  test('V6: finishing during a read and a glyph search aborts both; a fragment check is waited for (T35.1)', async () => {
    const { session, worker, log } = setup()
    const bytes = session.bytesOf('p1')!
    session.read('p1', bytes, 0)
    worker.reads[0].answer(reading(block('Alter Text', 700)))
    await settled()
    session.searchGlyphs('b', ['ß'], { digest: 'd', runId: 'r', expectedText: 'x' })
    void session.checkFragment(fragmentRequest(bytes))
    session.read('p1', bytes, 0)
    const finished = session.finish()
    await settled()
    expect(log.closed).toBe(0)
    expect(worker.fragments[0].signal.aborted).toBe(false)
    worker.fragments[0].answer(new ArrayBuffer(2))
    expect(await finished).toBe(true)
    expect(log.closed).toBe(1)
    expect([worker.reads[1].signal.aborted, worker.searches[0].signal.aborted]).toEqual([true, true])
    worker.reads[1].answer(reading())
    worker.searches[0].answer(new Map([['ß', null]]))
    await settled()
    expect(session.state).toMatchObject({ phase: { kind: 'closed' }, reading: null, fragment: { kind: 'editing' } })
  })

  test('V6: a panel that goes away (detach) aborts them too', async () => {
    const { session, worker, screen } = setup()
    session.read('p1', session.bytesOf('p1'), 0)
    void session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    session.detach(screen)
    expect([worker.reads[0].signal.aborted, worker.fragments[0].signal.aborted]).toEqual([true, true])
  })
})

describe('T35.1: a changed fragment is open work', () => {
  const setup = (options: { confirm?: boolean } = {}) => setupWith({ ...options, known: false })

  test('typed into the field and not taken yet: loose text, told to whoever listens, until it is taken or gone', () => {
    const { session } = setup()
    let told = 0
    session.subscribe(() => { told += 1 })
    expect(session.looseText).toBe(false)
    session.setFragmentOpen(FRAGMENT)
    expect(session.looseText).toBe(true)
    expect(told).toBe(1)
    session.setFragmentOpen(FRAGMENT)
    expect(told).toBe(1)
    session.setFragmentOpen(null)
    expect(session.looseText).toBe(false)
    expect(told).toBe(2)
  })

  test('typing on in the field after agreeing to leave without it: it counts again', async () => {
    const { session } = setup()
    session.setFragmentOpen(FRAGMENT)
    expect(await session.mayLeave()).toBe(true)
    expect(session.looseText).toBe(false)
    session.typeFragment(FRAGMENT)
    expect(session.looseText).toBe(true)
  })

  test('a display error takes the panel away: paragraph drafts wait for the next opening, only the field is lost', () => {
    const { session, screen } = setup()
    session.edit(KEY, 'Neuer Text', 'Alter Text', { start: 10, end: 10 })
    session.setFragmentOpen(FRAGMENT)
    expect(session.survive()).toEqual({ field: true })
    session.detach(screen)
    expect(session.looseText).toBe(false)
    expect(session.keptDrafts).toEqual({ [KEY]: 'Neuer Text' })
    session.open('p1', screen)
    expect(session.state.drafts.drafts).toEqual({ [KEY]: 'Neuer Text' })
    expect(session.survive()).toEqual({ field: false })
  })

  test('C1: finishing while its check runs waits for it; refused, it asks before the change goes', async () => {
    const { session, worker, questions, log } = setup({ confirm: false })
    session.setFragmentOpen(FRAGMENT)
    void session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    const finished = session.finish()
    await settled()
    expect(worker.fragments[0].signal.aborted).toBe(false)
    expect(log.closed).toBe(0)
    worker.fragments[0].fail(new Error('passt nicht'))
    expect(await finished).toBe(false)
    expect(questions).toHaveLength(1)
    expect(sayText(questions[0].title)).toBe('Offene Änderung verwerfen?')
    expect(session.state).toMatchObject({ phase: { kind: 'open' }, fragment: { kind: 'failed', id: FRAGMENT } })
  })

  test('C1: a check that passes while finishing is taken over; nothing is asked', async () => {
    const { session, worker, questions, log, store } = setup()
    session.setFragmentOpen(FRAGMENT)
    void session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    const finished = session.finish()
    await settled()
    worker.fragments[0].answer(new ArrayBuffer(2))
    expect(await finished).toBe(true)
    expect(store.canUndo).toBe(true)
    expect(questions).toHaveLength(0)
    expect(log.closed).toBe(1)
  })

  test('C2: a refused fragment counts at finishing and when the document is left', async () => {
    const { session, worker, questions } = setup({ confirm: false })
    session.setFragmentOpen(FRAGMENT)
    const checked = session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    worker.fragments[0].fail(new Error('passt nicht'))
    await checked
    expect(await session.finish()).toBe(false)
    expect(await session.mayLeave()).toBe(false)
    expect(questions).toHaveLength(2)
  })

  test('a refusal whose text has left the field (another fragment chosen) is not asked about (review T35)', async () => {
    const { session, worker, questions } = setup({ confirm: false })
    session.setFragmentOpen(FRAGMENT)
    const checked = session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    worker.fragments[0].fail(new Error('passt nicht'))
    await checked
    session.setFragmentOpen(null)
    expect(await session.finish()).toBe(true)
    expect(questions).toHaveLength(0)
  })

  test('a changed fragment that was not checked (empty text) counts too; a fragment and a draft count as two', async () => {
    const { session, questions } = setup({ confirm: false })
    session.setFragmentOpen(FRAGMENT)
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    expect(await session.finish()).toBe(false)
    expect(sayText(questions[0].title)).toBe('2 offene Änderungen verwerfen?')
  })

  test('mayLeave waits for a running fragment check before it lets the document go', async () => {
    const { session, worker, questions } = setup()
    session.setFragmentOpen(FRAGMENT)
    void session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    const leaving = session.mayLeave()
    await settled()
    expect(worker.fragments[0].signal.aborted).toBe(false)
    worker.fragments[0].fail(new Error('passt nicht'))
    expect(await leaving).toBe(true)
    expect(questions).toHaveLength(1)
  })

  test('C3: opening another fragment does not abort the check of the one left', async () => {
    const { session, worker } = setup()
    void session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    session.editFragment(keyOf('p1', 'other'))
    expect(worker.fragments[0].signal.aborted).toBe(false)
    expect(session.state.fragment).toMatchObject({ kind: 'checking', id: FRAGMENT })
  })

  test('L1: reading another page leaves a running fragment check alone; the next action does not abort it', async () => {
    const { session, worker } = setup()
    void session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    session.read('p2', new ArrayBuffer(16), 1)
    expect(session.state.fragment).toMatchObject({ kind: 'checking', id: FRAGMENT })
    session.editFragment(keyOf('p2', 'x'))
    expect(worker.fragments[0].signal.aborted).toBe(false)
  })

  test('L2: a check whose page changed meanwhile ends refused with a reason, not stuck on checking', async () => {
    const { session, worker, store } = setup()
    const checked = session.checkFragment(fragmentRequest(session.bytesOf('p1')!))
    store.restore({ overlays: [], pages: [{ ...store.state.pages![0], sourceId: 'other' }, store.state.pages![1]], pageSources: [{ id: 'other', bytes: new ArrayBuffer(4) }] } as never)
    worker.fragments[0].answer(new ArrayBuffer(2))
    await checked
    expect(session.state.fragment).toMatchObject({ kind: 'failed', id: FRAGMENT })
    expect(store.canUndo).toBe(false)
  })

  test('L4: finishing is marked before the first wait; a second finish (or Esc) does nothing', async () => {
    const { session, log } = setup()
    const first = session.finish()
    expect(session.state.phase).toEqual({ kind: 'finishing' })
    expect(await session.finish()).toBe(false)
    expect(await first).toBe(true)
    expect(log.before).toBe(1)
  })
})
