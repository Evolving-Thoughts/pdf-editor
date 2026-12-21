// Claude 8, Gemini 8, Codex 12: the service worker side of „Neue Version“ and of starting without a network.
import { describe, expect, test, vi } from 'vitest'
import { AppUpdateSession } from '../../src/core/pwa/appUpdate'
import { TAKEOVER_WAIT_MS, watchServiceWorker, type OfflineState, type WatchPorts } from '../../src/ui/serviceWorkerWatch'

class FakeWorker extends EventTarget {
  state: string
  messages: unknown[] = []
  constructor(state: string) { super(); this.state = state }
  postMessage(message: unknown) { this.messages.push(message) }
  to(state: string) { this.state = state; this.dispatchEvent(new Event('statechange')) }
}
class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  active: FakeWorker | null = null
  updates = 0
  async update() { this.updates++ }
}
const settled = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

function setup({ controlled = true, registration = new FakeRegistration(), open = false, register }: {
  controlled?: boolean; registration?: FakeRegistration; open?: boolean; register?: () => Promise<FakeRegistration>
} = {}) {
  const workers = Object.assign(new EventTarget(), {
    controller: controlled ? new FakeWorker('activated') : null as FakeWorker | null,
    registered: 0,
    register: async () => { workers.registered++; return register ? register() : registration },
  })
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const offline: OfflineState[] = [], timers: (() => void)[] = []
  const reload = vi.fn()
  const update = new AppUpdateSession({ mayLeave: async () => true, stand: () => 'same' })
  update.documentShown(open)
  const ports: WatchPorts = {
    workers, page, url: '/sw.js', reload, offline: state => { offline.push(state) },
    setTimeout: work => { timers.push(work); return timers.length - 1 },
    clearTimeout: timer => { timers[timer as number] = () => undefined },
  }
  const watch = watchServiceWorker(update, ports)
  return { watch, workers, page, offline, timers, reload, update, registration }
}

describe('a new version (Claude 8, Gemini 8)', () => {
  test('back in the foreground, a version that became ready while the tab slept is found', async () => {
    const { registration, page, update } = setup({ open: true })
    await settled()
    expect(update.state.kind).toBe('current')
    registration.waiting = new FakeWorker('installed')
    page.dispatchEvent(new Event('visibilitychange'))
    await settled()
    expect(update.state.kind).toBe('ready')
    expect(registration.updates).toBe(1)
  })

  test('a worker already installing when registering returned is watched until it is installed', async () => {
    const registration = new FakeRegistration(), installing = new FakeWorker('installing')
    registration.installing = installing
    const { update } = setup({ registration, open: true })
    await settled()
    registration.installing = null
    registration.waiting = installing
    installing.to('installed')
    expect(update.state.kind).toBe('ready')
  })

  test('a version told to take over that becomes redundant does not leave „Neu laden“ gone for good: back to „current“', async () => {
    const registration = new FakeRegistration(), waiting = new FakeWorker('installed')
    registration.waiting = waiting
    const { reload, update } = setup({ registration })
    await settled()
    expect(update.state.kind).toBe('applying')
    expect(waiting.messages).toEqual(['activate'])
    waiting.to('redundant')
    // Without a newer version: back to „current“ where the session can say so (lost), else a reload that loses nothing.
    expect(update.state.kind).toBe('current')
    expect(reload).not.toHaveBeenCalled()
  })

  test('a version that becomes redundant while a newer one waits: the newer one is told to take over', async () => {
    const registration = new FakeRegistration(), first = new FakeWorker('installed'), newer = new FakeWorker('installed')
    registration.waiting = first
    const { reload } = setup({ registration })
    await settled()
    registration.waiting = newer
    first.to('redundant')
    expect(newer.messages).toEqual(['activate'])
    expect(reload).not.toHaveBeenCalled()
  })

  test('a takeover that never comes ends after its wait: back to „current“', async () => {
    const registration = new FakeRegistration()
    registration.waiting = new FakeWorker('installed')
    const { reload, timers, update } = setup({ registration })
    await settled()
    expect(reload).not.toHaveBeenCalled()
    expect(timers).toHaveLength(1)
    timers[0]()
    expect(update.state.kind).toBe('current')
    expect(reload).not.toHaveBeenCalled()
    expect(TAKEOVER_WAIT_MS).toBeGreaterThan(0)
  })
})

describe('the same waiting version, looked at again (Gemini 7)', () => {
  test('back in the foreground while it takes over: its wait is not started again, and it is told only once', async () => {
    const registration = new FakeRegistration(), waiting = new FakeWorker('installed')
    registration.waiting = waiting
    const { page, timers, update } = setup({ registration })
    await settled()
    expect(update.state.kind).toBe('applying')
    for (let i = 0; i < 3; i++) { page.dispatchEvent(new Event('visibilitychange')); await settled() }
    expect(waiting.messages).toEqual(['activate'])
    expect(timers).toHaveLength(1)
    timers[0]()
    expect(update.state.kind).toBe('current')
  })

  test('a waiting version that becomes redundant while „Neu laden“ is offered: the offer goes', async () => {
    const registration = new FakeRegistration(), waiting = new FakeWorker('installed')
    registration.waiting = waiting
    const { update } = setup({ registration, open: true })
    await settled()
    expect(update.state.kind).toBe('ready')
    registration.waiting = null
    waiting.to('redundant')
    expect(update.state.kind).toBe('current')
  })

  test('the offered version becomes redundant while a newer one waits: „Neu laden“ stays and lets the newer one take over', async () => {
    const registration = new FakeRegistration(), first = new FakeWorker('installed'), newer = new FakeWorker('installed')
    registration.waiting = first
    const { update } = setup({ registration, open: true })
    await settled()
    registration.waiting = newer
    first.to('redundant')
    expect(update.state.kind).toBe('ready')
    expect(await update.apply()).toBe(true)
    expect(newer.messages).toEqual(['activate'])
    expect(first.messages).toEqual([])
  })

  test('„Neu laden“ for a version already redundant does not wait 15 s: back to „current“ at once', async () => {
    const registration = new FakeRegistration(), waiting = new FakeWorker('installed')
    registration.waiting = waiting
    const { update } = setup({ registration, open: true })
    await settled()
    // Redundant without the event reaching the page (a tab that slept).
    waiting.state = 'redundant'
    registration.waiting = null
    await update.apply()
    expect(update.state.kind).toBe('current')
    expect(waiting.messages).toEqual([])
  })
})

describe('ready without a network (Codex 12)', () => {
  test('the first install is watched: installing, then ready', async () => {
    const registration = new FakeRegistration(), installing = new FakeWorker('installing')
    registration.installing = installing
    const { offline } = setup({ controlled: false, registration })
    await settled()
    expect(offline.at(-1)).toBe('installing')
    registration.installing = null
    registration.active = installing
    installing.to('activated')
    expect(offline.at(-1)).toBe('ready')
  })

  test('a failed install is said, and a new try registers again', async () => {
    const registration = new FakeRegistration(), installing = new FakeWorker('installing')
    registration.installing = installing
    const { offline, watch, workers } = setup({ controlled: false, registration })
    await settled()
    registration.installing = null
    installing.to('redundant')
    expect(offline.at(-1)).toBe('failed')
    const again = new FakeWorker('installing')
    registration.installing = again
    watch.retry()
    await settled()
    expect(workers.registered).toBe(2)
    registration.installing = null
    registration.active = again
    again.to('activated')
    expect(offline.at(-1)).toBe('ready')
  })

  test('registering that fails (offline on the first visit) is said as failed', async () => {
    const { offline } = setup({ controlled: false, register: () => Promise.reject(new TypeError('offline')) })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await settled()
    expect(offline.at(-1)).toBe('failed')
  })
})
