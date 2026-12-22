import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppUpdateSession, type AppUpdatePorts } from '../core/pwa/appUpdate'
import { watchServiceWorker, type OfflineState } from './serviceWorkerWatch'
import { agreeToUnload } from './unloadQuestion'

/** Whether the app starts without a network (Codex 12): one per page, as the service worker registration is. */
class OfflineReadiness {
  state: OfflineState = 'unknown'
  private listeners = new Set<() => void>()
  /** Registers again after a failed install. */
  retry: () => void = () => undefined
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getState = () => this.state
  set = (state: OfflineState) => {
    if (state === this.state) return
    this.state = state
    for (const listener of this.listeners) listener()
  }
}
export const offlineReadiness = new OfflineReadiness()

/** T39.2: registers the service worker (production build only) and lets a new version take over only without an open
 *  document or after „Neu laden“. */
/** `work` reads the shown document and its unsaved work from stable objects (`workStand`); it is taken once. */
export function useAppUpdate(documents: { mayLeave(why: 'switch'): Promise<boolean>; stay(): void }, documentOpen: boolean, work: Pick<AppUpdatePorts, 'stand' | 'settle' | 'failed'>) {
  const [update] = useState(() => new AppUpdateSession({ mayLeave: () => documents.mayLeave('switch'), stay: () => documents.stay(), ...work }))
  useSyncExternalStore(update.subscribe, update.getState)

  useEffect(() => { update.documentShown(documentOpen) }, [documentOpen, update])

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const watch = watchServiceWorker(update, {
      workers: navigator.serviceWorker, page: document, url: `${import.meta.env.BASE_URL}sw.js`,
      reload: () => { agreeToUnload(() => update.reloadOnTakeover); location.reload() }, offline: offlineReadiness.set,
      setTimeout: (work, ms) => window.setTimeout(work, ms), clearTimeout: timer => window.clearTimeout(timer as number),
    })
    offlineReadiness.retry = watch.retry
    return () => { watch.stop(); offlineReadiness.retry = () => undefined }
  }, [update])
  return update
}

/** For the start page: whether the app is kept for use without a network. */
export function useOfflineReadiness() {
  return useSyncExternalStore(offlineReadiness.subscribe, offlineReadiness.getState)
}
