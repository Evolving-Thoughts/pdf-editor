import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppUpdateSession, type AppUpdatePorts } from '../core/pwa/appUpdate'

/** T39.2: registers the service worker (production build only) and lets a new version take over only without an open
 *  document or after „Neu laden“. */
/** `work` reads the shown document and its unsaved work from stable objects (`workStand`); it is taken once. */
export function useAppUpdate(documents: { mayLeave(why: 'switch'): Promise<boolean> }, documentOpen: boolean, work: Pick<AppUpdatePorts, 'stand' | 'settle' | 'failed'>) {
  const [update] = useState(() => new AppUpdateSession({ mayLeave: () => documents.mayLeave('switch'), ...work }))
  useSyncExternalStore(update.subscribe, update.getState)

  useEffect(() => { update.documentShown(documentOpen) }, [documentOpen, update])

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const workers = navigator.serviceWorker
    let registration: ServiceWorkerRegistration | null = null
    // The first install has no controller yet: that is not a new version.
    const check = () => {
      const waiting = registration?.waiting
      if (waiting && workers.controller) update.found(() => waiting.postMessage('activate'))
    }
    // The worker that controls this page keeps its version's files while the tab is open: it learns the tab here, also when
    // its note from loading the page is missing (review 4). Only a version number and the tab's id are kept.
    const announce = () => workers.controller?.postMessage({ type: 'loaded' })
    announce()
    // Controlled for the first time (first visit): the app already runs this version.
    let controlled = !!workers.controller
    const onTakeover = () => {
      if (!controlled) { controlled = true; announce(); return }
      if (update.reloadOnTakeover) location.reload()
      // Another tab let the new version take over: here it is loaded by reloading, with the same consent.
      else update.found(() => location.reload())
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void registration?.update().catch(() => undefined) }
    workers.addEventListener('controllerchange', onTakeover)
    document.addEventListener('visibilitychange', onVisible)
    void workers.register(`${import.meta.env.BASE_URL}sw.js`).then(found => {
      registration = found
      check()
      found.addEventListener('updatefound', () => {
        const worker = found.installing
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') check() })
      })
    }, problem => console.warn('Service worker not registered', problem))
    return () => {
      workers.removeEventListener('controllerchange', onTakeover)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [update])
  return update
}
