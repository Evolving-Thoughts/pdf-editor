import { describe, expect, it, vi } from 'vitest'
import { AppUpdateSession, NO_OPEN_WORK, workOpen, workStand, type OpenWork } from '../../../src/core/pwa/appUpdate'
import { EditorStore } from '../../../src/core/editorStore'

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

  it('typed but not yet taken text and an open „Text ändern“ count as work: they change the stand (Review Codex r3 3)', () => {
    const store = new EditorStore(), sourceText = { version: 0, getVersion() { return this.version } }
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
    const store = new EditorStore(), sourceText = { version: 0, getVersion() { return this.version } }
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
