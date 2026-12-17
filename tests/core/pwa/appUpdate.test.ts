import { describe, expect, it, vi } from 'vitest'
import { AppUpdateSession } from '../../../src/core/pwa/appUpdate'

function setup(open: boolean, leave = true) {
  const ports = { mayLeave: vi.fn(async () => leave), activate: vi.fn() }
  const update = new AppUpdateSession(ports)
  update.documentShown(open)
  const found = () => update.found(ports.activate)
  return { ports, update, found, close: () => update.documentShown(false) }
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
})
