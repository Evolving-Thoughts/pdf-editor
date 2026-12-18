// The browser side of T39.2: registers the service worker, hands a waiting new version to the update session, and says whether
// the app is ready to start without a network. Plain, with the browser objects passed in, so it is tested without a browser.
import type { AppUpdateSession } from '../core/pwa/appUpdate'

/** unknown: not asked yet (or no service worker here). installing: the app's files are being kept. ready: it starts without a
 *  network. failed: keeping them failed (connection cut, storage full); a new try is offered (Codex 12). */
export type OfflineState = 'unknown' | 'installing' | 'ready' | 'failed'

/** How long a version that was told to take over may take before the page stops waiting for it (Claude 8, Gemini 8). */
export const TAKEOVER_WAIT_MS = 15_000

interface WorkerLike extends EventTarget { readonly state: string; postMessage(message: unknown): void }
interface RegistrationLike extends EventTarget {
  readonly installing: WorkerLike | null
  readonly waiting: WorkerLike | null
  readonly active: WorkerLike | null
  update(): Promise<unknown>
}
export interface WatchPorts {
  workers: EventTarget & { readonly controller: WorkerLike | null; register(url: string): Promise<RegistrationLike> }
  page: EventTarget & { readonly visibilityState: string }
  url: string
  reload(): void
  offline(state: OfflineState): void
  setTimeout(work: () => void, ms: number): unknown
  clearTimeout(timer: unknown): void
}

/** Starts watching; the result stops it and offers `retry` for a failed install. */
export function watchServiceWorker(update: AppUpdateSession, ports: WatchPorts): { stop(): void; retry(): void } {
  const { workers, page } = ports
  let registration: RegistrationLike | null = null
  let stopped = false
  let waitingFor: { worker: WorkerLike; timer: unknown } | null = null

  const offlineNow = () => {
    if (!registration) return
    if (registration.active) ports.offline('ready')
    else if (registration.installing || registration.waiting) ports.offline('installing')
  }
  // The waiting version last handed to the session: the one „Neu laden“ lets take over.
  let offered: WorkerLike | null = null
  const lost = () => {
    const end = (update as { lost?: () => void }).lost
    if (typeof end === 'function') { end.call(update); void look(); return true }
    return false
  }
  // A version told to take over that never does (it became redundant, the browser dropped it). A newer waiting version is
  // handed on with the same consent; else the session goes back to „current“ (`lost`, where the session has it) and looks
  // again; without `lost` the page reloads if that loses nothing agreed to.
  const notTaken = (worker: WorkerLike) => {
    if (waitingFor?.worker !== worker || stopped) return
    ports.clearTimeout(waitingFor.timer)
    waitingFor = null
    const next = registration?.waiting
    if (next && next !== worker && next.state !== 'redundant') {
      offer(next)
      // Told to take over (or ended again): nothing more to do here.
      if (waitingFor !== null || update.state.kind !== 'applying') return
    }
    if (lost()) return
    if (update.reloadOnTakeover) ports.reload()
    else void look()
  }
  // A waiting version that becomes redundant: while told to take over, see notTaken; while only offered (Gemini 7), a newer
  // waiting one is offered instead, else the offer goes.
  const watched = new WeakSet<WorkerLike>()
  const watch = (worker: WorkerLike) => {
    if (watched.has(worker)) return
    watched.add(worker)
    worker.addEventListener('statechange', () => {
      if (worker.state !== 'redundant' || stopped) return
      if (waitingFor?.worker === worker) { notTaken(worker); return }
      if (offered !== worker || update.state.kind !== 'ready') return
      offered = null
      const next = registration?.waiting
      if (next && next !== worker && next.state !== 'redundant') offer(next)
      else lost()
    })
  }
  const takeOver = (worker: WorkerLike) => {
    if (waitingFor) ports.clearTimeout(waitingFor.timer)
    waitingFor = { worker, timer: ports.setTimeout(() => notTaken(worker), TAKEOVER_WAIT_MS) }
    // Already gone (its event passed while the tab slept): no waiting for a takeover that cannot come (Gemini 7).
    if (worker.state === 'redundant') { notTaken(worker); return }
    watch(worker)
    worker.postMessage('activate')
  }
  // One function per worker (Gemini 7): the session tells a newer waiting worker from the one it already has by reference, so
  // looking again (back in the foreground) neither restarts the wait nor tells the same worker again.
  const activators = new WeakMap<WorkerLike, () => void>()
  const offer = (worker: WorkerLike) => {
    let activate = activators.get(worker)
    if (!activate) { activate = () => takeOver(worker); activators.set(worker, activate) }
    offered = worker
    watch(worker)
    update.found(activate)
  }
  // The first install has no controller yet: that is not a new version.
  const check = () => {
    const waiting = registration?.waiting
    if (waiting && waiting.state !== 'redundant' && workers.controller) offer(waiting)
    offlineNow()
  }
  const watchInstalling = (worker: WorkerLike | null) => {
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' || worker.state === 'activated') check()
      // An install that failed, with nothing active: the app does not start without a network yet.
      else if (worker.state === 'redundant' && !registration?.active && !registration?.installing) ports.offline('failed')
    })
  }
  const look = async () => {
    if (!registration) return
    await registration.update().catch(() => undefined)
    if (!stopped) check()
  }

  // The worker that controls this page keeps its version's files while the tab is open: it learns the tab here, also when
  // its note from loading the page is missing (review 4). Only a version number and the tab's id are kept.
  const announce = () => workers.controller?.postMessage({ type: 'loaded' })
  announce()
  // Controlled for the first time (first visit): the app already runs this version.
  let controlled = !!workers.controller
  const onTakeover = () => {
    if (waitingFor) { ports.clearTimeout(waitingFor.timer); waitingFor = null }
    if (!controlled) { controlled = true; announce(); offlineNow(); return }
    if (update.reloadOnTakeover) ports.reload()
    // Another tab let the new version take over: here it is loaded by reloading, with the same consent.
    else update.found(() => ports.reload())
  }
  // Back in the foreground (a phone tab suspended for hours): a version that became ready meanwhile is found too.
  const onVisible = () => { if (page.visibilityState === 'visible') { check(); void look() } }
  workers.addEventListener('controllerchange', onTakeover)
  page.addEventListener('visibilitychange', onVisible)

  const register = () => {
    ports.offline(workers.controller ? 'ready' : 'installing')
    workers.register(ports.url).then(found => {
      if (stopped) return
      const first = !registration
      registration = found
      if (first) found.addEventListener('updatefound', () => watchInstalling(found.installing))
      // One already installing when registering returned: its updatefound has passed.
      watchInstalling(found.installing)
      check()
    }, problem => {
      console.warn('Service worker not registered', problem)
      if (!stopped && !registration?.active) ports.offline('failed')
    })
  }
  register()

  return {
    stop() {
      stopped = true
      if (waitingFor) ports.clearTimeout(waitingFor.timer)
      workers.removeEventListener('controllerchange', onTakeover)
      page.removeEventListener('visibilitychange', onVisible)
    },
    retry: register,
  }
}
