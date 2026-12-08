import { describe, expect, test } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import type { DocumentPage } from '../../src/core/pages'
import { sayText } from '../../src/i18n'
import { paragraphIdentity } from '../../src/core/sourceText/paragraphFlow'
import {
  keyOf, SourceTextSession, type CheckAnswer, type CheckRequest, type FinishQuestion, type SessionScreen,
} from '../../src/core/sourceText/session'

const page = (id: string, sourceIndex: number): DocumentPage =>
  ({ id, name: String(sourceIndex + 1), sourceId: 'original', sourceIndex, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 })
const IDENT = paragraphIdentity('Alter Text', 72, 700)
const OTHER = paragraphIdentity('Zweiter Absatz', 72, 600)
const KEY = keyOf('p1', IDENT)
const settled = () => new Promise(resolve => setTimeout(resolve))

/** A played check worker: each check waits until the test answers it. */
function playedWorker() {
  const calls: { request: CheckRequest; signal: AbortSignal; answer: (answer: CheckAnswer) => void; fail: (problem: Error) => void }[] = []
  return {
    calls,
    check: (request: CheckRequest, signal: AbortSignal) => new Promise<CheckAnswer>((answer, fail) => { calls.push({ request, signal, answer, fail }) }),
  }
}

function setup(options: { confirm?: boolean } = {}) {
  const store = new EditorStore()
  store.restore({ overlays: [], pages: [page('p1', 0), page('p2', 1)], pageSources: [] })
  const original = new ArrayBuffer(8)
  const questions: FinishQuestion[] = []
  let now = 0
  const session = new SourceTextSession(store, {
    original: () => original,
    now: () => (now += 5000),
  })
  const worker = playedWorker()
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

describe('a Text ändern session', () => {
  test('typing → check starts on leaving → a new key press aborts it → the next check passes → taking over is one command', async () => {
    const { store, session, worker } = setup()
    session.setActive({ id: KEY, range: { start: 0, end: 0 } })
    session.edit(KEY, 'Neuer Text', 'Alter Text', { start: 10, end: 10 })
    expect(session.status(KEY)).toEqual({ kind: 'draft' })
    session.leave(KEY, 'Neuer Text')
    expect(session.status(KEY)).toEqual({ kind: 'checking' })
    expect(worker.calls[0].request).toMatchObject({ pageId: 'p1', ident: IDENT, text: 'Neuer Text', way: { kind: 'plain' }, sourceIndex: 0 })

    session.edit(KEY, 'Neuer Text!', 'Alter Text', { start: 11, end: 11 })
    expect(worker.calls[0].signal.aborted).toBe(true)
    expect(session.status(KEY)).toEqual({ kind: 'draft' })

    session.leave(KEY, 'Neuer Text!')
    await settled()
    expect(worker.calls).toHaveLength(2)
    const newIdent = paragraphIdentity('Neuer Text!', 72, 700)
    worker.calls[1].answer({ kind: 'passed', bytes: new ArrayBuffer(4), ident: newIdent, moved: [] })
    await settled()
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
    session.edit(KEY, 'AB', 'Alter Text', { start: 2, end: 2 })
    worker.calls[0].answer({ kind: 'passed', bytes: new ArrayBuffer(4), ident: 'x', moved: [] })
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
    expect(worker.calls).toHaveLength(1)
    expect(session.status(second)).toEqual({ kind: 'queued' })
    worker.calls[0].answer({ kind: 'refused', reason: 'Zu lang.' })
    await settled()
    expect(session.status(KEY)).toEqual({ kind: 'refused', reason: 'Zu lang.' })
    expect(worker.calls).toHaveLength(2)
    expect(worker.calls[1].request.ident).toBe(OTHER)
  })

  test('a paragraph that does not fit stays open with its reason and is not checked', () => {
    const { session, worker } = setup()
    session.edit(KEY, 'Viel zu langer Text', 'Alter Text', { start: 0, end: 0 })
    session.leave(KEY, 'Viel zu langer Text', '2 Zeilen zu lang')
    expect(session.status(KEY)).toEqual({ kind: 'refused', reason: '2 Zeilen zu lang' })
    expect(worker.calls).toHaveLength(0)
  })

  test('the worker failing refuses the paragraph with its words', async () => {
    const { session, worker } = setup()
    session.edit(KEY, 'X', 'Alter Text', { start: 1, end: 1 })
    session.leave(KEY, 'X')
    worker.calls[0].fail(new Error('Die Schrift fehlt. Es wurde nichts verändert.'))
    await settled()
    expect(session.status(KEY)).toEqual({ kind: 'refused', reason: 'Die Schrift fehlt.' })
  })

  test('undo takes back draft steps first, then the command', async () => {
    const { store, session, worker } = setup()
    const second = keyOf('p1', OTHER)
    session.edit(KEY, 'Neu', 'Alter Text', { start: 3, end: 3 })
    session.leave(KEY, 'Neu')
    worker.calls[0].answer({ kind: 'passed', bytes: new ArrayBuffer(4), ident: paragraphIdentity('Neu', 72, 700), moved: [] })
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
    session.setFragmentOpen(true)
    expect(session.historyTarget(false)).toBeNull()
    session.setFragmentOpen(false)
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

  test('rekey after taking over: pushed paragraphs keep their drafts under their new place', async () => {
    const { session, worker } = setup()
    const below = keyOf('p1', OTHER), moved = paragraphIdentity('Zweiter Absatz', 72, 588)
    session.edit(below, 'Geändert', 'Zweiter Absatz', { start: 0, end: 0 })
    session.edit(KEY, 'Länger', 'Alter Text', { start: 0, end: 0 })
    session.choose(KEY, 'Länger', { kind: 'push', shift: 12 })
    expect(worker.calls[0].request.way).toEqual({ kind: 'push', shift: 12 })
    worker.calls[0].answer({ kind: 'passed', bytes: new ArrayBuffer(4), ident: paragraphIdentity('Länger', 72, 700), moved: [{ from: OTHER, to: moved }] })
    await settled()
    expect(session.state.drafts.drafts).toEqual({ [keyOf('p1', moved)]: 'Geändert' })
    session.stepHistory(false)
    expect(session.state.drafts.drafts).toEqual({})
  })

  test('the page changed under a check: the check is queued again for the new page', async () => {
    const { store, session, worker } = setup()
    session.edit(KEY, 'Neu', 'Alter Text', { start: 0, end: 0 })
    session.leave(KEY, 'Neu')
    store.restore({ overlays: [], pages: [{ ...page('p1', 0), sourceId: 's2' }, page('p2', 1)], pageSources: [{ id: 's2', bytes: new ArrayBuffer(2) }] })
    worker.calls[0].answer({ kind: 'passed', bytes: new ArrayBuffer(4), ident: 'x', moved: [] })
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
    session.leave(KEY, 'Offen', 'passt nicht')
    expect(await session.finish()).toBe(false)
    expect([sayText(questions[0].title), sayText(questions[0].confirmLabel)]).toEqual(['Offene Änderung verwerfen?', 'Verwerfen und beenden'])
    expect(log.closed).toBe(0)
    expect(session.state.phase).toEqual({ kind: 'open' })
    expect(session.state.drafts.drafts[KEY]).toBe('Offen')
  })

  test('confirmed, it closes and starts empty next time', async () => {
    const { session, questions, log } = setup()
    session.edit(KEY, 'Offen', 'Alter Text', { start: 0, end: 0 })
    session.leave(KEY, 'Offen', 'passt nicht')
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
    expect(session.state.phase).toEqual({ kind: 'closing' })
    expect(log.closed).toBe(0)
    worker.calls[0].answer({ kind: 'passed', bytes: new ArrayBuffer(4), ident: 'neu', moved: [] })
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
    expect(await session.finish()).toBe(false)
    worker.calls[0].answer({ kind: 'refused', reason: 'Nein' })
    await first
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
