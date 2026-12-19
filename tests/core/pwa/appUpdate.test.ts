import { describe, expect, it, vi } from 'vitest'
import { AppUpdateSession, NO_OPEN_WORK, workOpen, workStand, type OpenWork } from '../../../src/core/pwa/appUpdate'
import { EditorStore } from '../../../src/core/editorStore'
import { addOverlay } from '../../../src/core/commands'
import { SourceTextSession, type SessionScreen } from '../../../src/core/sourceText/session'

function setup(open: boolean, leave = true) {
  let stand = 'A:1'
  const ports = { mayLeave: vi.fn(async () => leave), activate: vi.fn(), stand: () => stand, settle: vi.fn() }
  const update = new AppUpdateSession(ports)
  update.documentShown(open)
  const found = () => update.found(ports.activate)
  return { ports, update, found, close: () => update.documentShown(false), edit: (next: string) => { stand = next } }
}

describe('T39.2: a new version takes over only without an open document or with consent', () => {
  it('without an open document the new version takes over at once', () => {
    const { ports, update, found } = setup(false)
    found()
    expect(update.state.kind).toBe('applying')
    expect(update.reloadOnTakeover).toBe(true)
    expect(ports.activate).toHaveBeenCalledTimes(1)
  })

  it('a document opened before the new version took over is not reloaded away; it waits for consent (Review Codex 10)', async () => {
    const { ports, update, found } = setup(false)
    found()
    expect(update.state.kind).toBe('applying')
    update.documentShown(true)
    expect(update.state.kind).toBe('ready')
    expect(update.reloadOnTakeover).toBe(false)
    expect(await update.apply()).toBe(true)
    expect(ports.mayLeave).toHaveBeenCalledTimes(1)
    expect(update.reloadOnTakeover).toBe(true)
  })

  it('with an open document it waits, and nothing is activated', () => {
    const { ports, update, found } = setup(true)
    found()
    expect(update.state.kind).toBe('ready')
    expect(update.reloadOnTakeover).toBe(false)
    expect(ports.activate).not.toHaveBeenCalled()
  })

  it('closing the document lets the waiting version take over', () => {
    const { ports, update, found, close } = setup(true)
    found()
    close()
    expect(update.state.kind).toBe('applying')
    expect(ports.activate).toHaveBeenCalledTimes(1)
  })

  it('„Neu laden“ asks about unsaved work first; a no keeps the document and the old version', async () => {
    const { ports, update, found } = setup(true, false)
    found()
    expect(await update.apply()).toBe(false)
    expect(ports.mayLeave).toHaveBeenCalledTimes(1)
    expect(update.state.kind).toBe('ready')
    expect(ports.activate).not.toHaveBeenCalled()
  })

  it('„Neu laden“ with consent activates once, also when pressed twice', async () => {
    const { ports, update, found } = setup(true)
    found()
    const [first, second] = await Promise.all([update.apply(), update.apply()])
    expect([first, second]).toEqual([true, true])
    expect(ports.activate).toHaveBeenCalledTimes(1)
  })

  it('a version found again while one takes over changes nothing', () => {
    const { ports, found } = setup(false)
    found()
    found()
    expect(ports.activate).toHaveBeenCalledTimes(1)
  })

  it('consent covers the document and edits it was given for; another one or a later edit is asked about again (Review Codex r2 7)', async () => {
    const { ports, update, found, edit } = setup(true)
    found()
    expect(await update.apply()).toBe(true)
    expect(update.reloadOnTakeover).toBe(true)
    edit('A:2')
    expect(update.reloadOnTakeover).toBe(false)
    // The takeover arrives: here it waits again for „Neu laden“.
    const reload = vi.fn()
    update.found(reload)
    expect(update.state.kind).toBe('ready')
    expect(await update.apply()).toBe(true)
    expect(ports.mayLeave).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('an edit made while unsaved work is asked about or saved is not covered: it waits, nothing reloads (Review Codex r3 2)', async () => {
    const { ports, update, found, edit } = setup(true)
    found()
    ports.mayLeave.mockImplementationOnce(async () => { edit('A:2'); return true })
    expect(await update.apply()).toBe(false)
    expect(update.state.kind).toBe('ready')
    expect(ports.activate).not.toHaveBeenCalled()
    // Asked again, with nothing changing meanwhile, it takes over.
    expect(await update.apply()).toBe(true)
    expect(ports.activate).toHaveBeenCalledTimes(1)
    // Typed text is taken into the document before the question, so that step is no change of its own.
    expect(ports.settle).toHaveBeenCalledTimes(2)
  })

  it('leaving agreed to, but no reload follows: the document stays, and says so to its holders (Codex 4)', async () => {
    const stay = vi.fn()
    let stand = 'A:1'
    const update = new AppUpdateSession({ mayLeave: async () => { stand = 'A:2'; return true }, stand: () => stand, stay })
    update.documentShown(true)
    update.found(() => undefined)
    expect(await update.apply()).toBe(false)
    expect(stay).toHaveBeenCalledOnce()
    const agreed = new AppUpdateSession({ mayLeave: async () => true, stand: () => 'A:1', stay })
    agreed.documentShown(true)
    agreed.found(() => undefined)
    expect(await agreed.apply()).toBe(true)
    expect(stay).toHaveBeenCalledOnce()
    agreed.lost()
    expect(stay).toHaveBeenCalledTimes(2)
  })

  it('every „Neu laden“ that does not take over says the document stays: a no, a failed question, the version gone meanwhile (Codex r5 2)', async () => {
    const stay = vi.fn()
    const no = new AppUpdateSession({ mayLeave: async () => false, stand: () => 'A:1', stay })
    no.documentShown(true)
    no.found(() => undefined)
    expect(await no.apply()).toBe(false)
    expect(stay).toHaveBeenCalledTimes(1)
    const failing = new AppUpdateSession({ mayLeave: async () => { throw new Error('guard failed') }, stand: () => 'A:1', stay, failed: () => undefined })
    failing.documentShown(true)
    failing.found(() => undefined)
    expect(await failing.apply()).toBe(false)
    expect(stay).toHaveBeenCalledTimes(2)
    let gone: () => void = () => undefined
    const lost = new AppUpdateSession({ mayLeave: () => new Promise<boolean>(answer => { gone = () => { lost.lost(); answer(true) } }), stand: () => 'A:1', stay })
    lost.documentShown(true)
    lost.found(() => undefined)
    const asked = lost.apply()
    await Promise.resolve()
    gone()
    expect(await asked).toBe(false)
    expect(stay).toHaveBeenCalledTimes(3)
  })

  it('„Text ändern“ drafts agreed to be let go count again when another holder says no (Codex r5 2)', async () => {
    const stays: (() => void)[] = []
    const store = new EditorStore()
    const source = new SourceTextSession(store, { original: () => null, now: () => 0, documents: {
      guard: () => () => undefined, onDocument: () => () => undefined, onStay: listener => { stays.push(listener); return () => undefined },
    } })
    const screen: SessionScreen = {
      worker: { inspect: async () => { throw new Error('no') }, preview: async () => new ArrayBuffer(0), render: async () => undefined, glyphs: async () => new Map() },
      beforeFinish: async () => undefined, close: () => undefined, confirm: async () => true, openDraft: () => undefined, showPage: () => undefined,
    }
    source.open('p1', screen)
    source.edit('p1\u0001x', 'Neu', 'Alt', { start: 0, end: 0 })
    // „Text ändern“ agrees to let its draft go; saving the document then fails and the person keeps it.
    const update = new AppUpdateSession({
      mayLeave: async () => { await source.mayLeave(); return false },
      stand: () => workStand({ generation: 1, store, sourceText: source }), stay: () => stays.forEach(stay => stay()),
    })
    update.documentShown(true)
    update.found(() => undefined)
    expect(await update.apply()).toBe(false)
    expect(source.keptDrafts).toEqual({ 'p1\u0001x': 'Neu' })
  })

  it('typed but not yet taken text and an open „Text ändern“ count as work: they change the stand (Review Codex r3 3)', () => {
    const store = new EditorStore(), sourceText = { version: 0, getWorkVersion() { return this.version } }
    const stand = () => workStand({ generation: 1, store, sourceText })
    const before = stand()
    store.typed.set('t', 'Hallo')
    expect(stand()).not.toBe(before)
    const typed = stand()
    sourceText.version += 1
    expect(stand()).not.toBe(typed)
  })
})

describe('Gemini review 6: work outside a document holds a new version back as well', () => {
  it('a scan, a file being opened, the password or details dialog, the vault dialog, a question and moving old data each keep it waiting', () => {
    expect(workOpen(NO_OPEN_WORK)).toBe(false)
    for (const part of Object.keys(NO_OPEN_WORK) as (keyof OpenWork)[]) {
      const { ports, update, found, close } = setup(workOpen({ ...NO_OPEN_WORK, [part]: true }))
      found()
      expect(update.state.kind, part).toBe('ready')
      expect(ports.activate, part).not.toHaveBeenCalled()
      // Once the work is done, nothing is lost: it takes over.
      close()
      expect(update.state.kind, part).toBe('applying')
    }
  })

  it('work begun after consenting (a scan, the details …) changes the stand: the takeover then waits instead of reloading (Codex r4 4)', () => {
    const store = new EditorStore(), sourceText = { version: 0, getWorkVersion() { return this.version } }
    let work: OpenWork = { ...NO_OPEN_WORK, document: true }
    const stand = () => workStand({ generation: 1, store, sourceText, work })
    const update = new AppUpdateSession({ mayLeave: async () => true, stand })
    return (async () => {
      update.documentShown(true)
      update.found(() => {})
      expect(await update.apply()).toBe(true)
      expect(update.reloadOnTakeover).toBe(true)
      for (const part of Object.keys(NO_OPEN_WORK).filter(part => part !== 'document') as (keyof OpenWork)[]) {
        work = { ...NO_OPEN_WORK, document: true, [part]: true }
        expect(update.reloadOnTakeover, part).toBe(false)
      }
    })()
  })
})

it('a question about unsaved work that fails is said, the new version keeps waiting, nothing is left unhandled (Gemini review 10)', async () => {
  const failed = vi.fn()
  const update = new AppUpdateSession({ mayLeave: async () => { throw new Error('guard failed') }, stand: () => 'A:1', failed })
  update.documentShown(true)
  const activate = vi.fn()
  update.found(activate)
  expect(await update.apply()).toBe(false)
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: 'guard failed' }))
  expect(update.state.kind).toBe('ready')
  expect(activate).not.toHaveBeenCalled()
})

describe('„Neu laden“ with „Text ändern“ open, and a waiting version that goes away (Gemini 8, Claude 8)', () => {
  const textSession = () => {
    const store = new EditorStore()
    const session = new SourceTextSession(store, { original: () => null, now: () => 0 })
    const screen: SessionScreen = {
      worker: { inspect: async () => { throw new Error('no') }, preview: async () => new ArrayBuffer(0), render: async () => undefined, glyphs: async () => new Map() },
      beforeFinish: async () => session.setActive(null), close: () => undefined, confirm: async () => true, openDraft: () => undefined, showPage: () => undefined,
    }
    session.open('p1', screen)
    return { store, session }
  }

  it('asking „Text ändern“ (nothing open) is no change of its own: the update takes over', async () => {
    const { store, session } = textSession()
    const update = new AppUpdateSession({ mayLeave: () => session.mayLeave(), stand: () => workStand({ generation: 1, store, sourceText: session }) })
    update.documentShown(true)
    const activate = vi.fn()
    update.found(activate)
    expect(await update.apply()).toBe(true)
    expect(activate).toHaveBeenCalledOnce()
  })

  it('a fitting paragraph open in „Text ändern“ is taken into the document before asking: that is no change of the person, the update takes over (Gemini 5)', async () => {
    const store = new EditorStore()
    const session = new SourceTextSession(store, { original: () => null, now: () => 0 })
    const key = 'p1\u0001x'
    // The panel leaves the open paragraph; its text fits and passes the check: one command, the draft is gone.
    const commit = () => {
      if (!(key in session.state.drafts.drafts)) return
      store.dispatch(addOverlay({ id: 't', pageId: 'p1', x: 1, y: 1, text: 'Neu', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }))
      session.rekey(new Map([[key, null]]))
    }
    const screen: SessionScreen = {
      worker: { inspect: async () => { throw new Error('no') }, preview: async () => new ArrayBuffer(0), render: async () => undefined, glyphs: async () => new Map() },
      beforeFinish: async () => commit(), close: () => undefined, confirm: async () => true, openDraft: () => undefined, showPage: () => undefined,
    }
    session.open('p1', screen)
    session.edit(key, 'Neu', 'Alt', { start: 0, end: 0 })
    const settle = () => session.takeFitting()
    const update = new AppUpdateSession({ mayLeave: () => session.mayLeave(), stand: () => workStand({ generation: 1, store, sourceText: session }), settle })
    update.documentShown(true)
    const activate = vi.fn()
    update.found(activate)
    expect(await update.apply()).toBe(true)
    expect(activate).toHaveBeenCalledOnce()
    expect(store.canUndo).toBe(true)
  })

  it('a draft typed meanwhile still counts as a change', () => {
    const { store, session } = textSession()
    const stand = () => workStand({ generation: 1, store, sourceText: session })
    const before = stand()
    session.setActive(null)
    expect(stand()).toBe(before)
    session.edit('p1\u0001x', 'Neu', 'Alt', { start: 0, end: 0 })
    expect(stand()).not.toBe(before)
  })

  it('typing on in the same changed fragment changes the stand: consent given before does not cover it (Codex r5 4)', async () => {
    const { store, session } = textSession()
    const fragment = 'p1\u0001r'
    session.setFragmentOpen(fragment)
    const update = new AppUpdateSession({ mayLeave: async () => true, stand: () => workStand({ generation: 1, store, sourceText: session }) })
    update.documentShown(true)
    update.found(() => undefined)
    expect(await update.apply()).toBe(true)
    expect(update.reloadOnTakeover).toBe(true)
    // The panel reports each letter typed into the replacement field; the fragment stays open and its id the same.
    session.typeFragment(fragment)
    session.setFragmentOpen(fragment)
    expect(update.reloadOnTakeover).toBe(false)
  })

  it('the waiting worker became redundant while taking over: a newer one is activated; none at all, nothing hangs in „applying“', () => {
    const { update, found } = setup(false)
    found()
    expect(update.state.kind).toBe('applying')
    const newer = vi.fn()
    update.found(newer)
    expect(newer).toHaveBeenCalledOnce()
    expect(update.state.kind).toBe('applying')
    update.lost()
    expect(update.state).toEqual({ kind: 'current' })
    const again = vi.fn()
    update.found(again)
    expect(again).toHaveBeenCalledOnce()
  })
})
