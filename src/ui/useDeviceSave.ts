import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { t } from '../i18n'
import type { DocumentSession } from '../core/documentSession'
import type { EditorStore } from '../core/editorStore'
import { DeviceSave, type RecentProblem } from '../core/persistence/deviceSave'
import type { VaultSession } from '../core/vault/vault'
import type { SourceTextSession } from '../core/sourceText/session'
import { firstPagePreview, previewKey } from './draftPreview'

/** The line for each problem with „Zuletzt bearbeitet“ or a save. */
function recentProblemText(kind: RecentProblem): string {
  const drafts = t.pages.drafts, main = t.app.main
  switch (kind) {
    case 'unavailable': return drafts.unavailable
    case 'listFailed': return drafts.listFailed
    case 'storageFull': return drafts.storageFull
    case 'saveFailed': return drafts.saveFailed
    case 'saveFailedRetry': return drafts.saveFailedRetry
    case 'keptBeside': return drafts.keptBeside
    case 'previousNotSaved': return main.previousDraftNotSaved
    case 'newNotSaved': return main.newDraftNotSaved
    case 'notSaved': return main.draftNotSaved
    case 'notDeleted': return main.draftNotDeleted
  }
}

/** Whether the page is being left as the person agreed to (Codex r5 6): a reload after „Neu laden“, for the stand agreed to. */
let unloadAgreed: () => boolean = () => false
/** Called right before such a reload: the browser does not ask once more, so a cancelled question cannot leave the update
 *  hanging. Only while `agreed` holds: an edit since asks again. */
export function agreeToUnload(agreed: () => boolean) { unloadAgreed = agreed }

/** The browser asks itself whether the tab may close; its words cannot be chosen. */
export function askBeforeUnload(event: BeforeUnloadEvent) {
  if (unloadAgreed()) return
  event.preventDefault()
  event.returnValue = true
}

/** Speichern auf dem Gerät (T34.2): the framework-free holder, connected to the document session while the app runs.
 *  Saves only into the open vault (T39.1). `confirmUnsaved` asks whether a document with unsaved changes may be left anyway. */
export function useDeviceSave(store: EditorStore, session: DocumentSession, vault: VaultSession, sourceText: SourceTextSession,
  confirmUnsaved: (why: 'failed' | 'noVault') => Promise<boolean>) {
  const [device] = useState(() => new DeviceSave({
    open: fresh => vault.ready(fresh), store, draft: () => session.draft, confirmUnsaved, moved: (draft, id) => session.moveDraft(draft, id),
    vault: { isOpen: () => vault.state.kind === 'open', subscribe: vault.subscribe, id: () => vault.vaultId },
    pages: { view: () => session.pageView.kind, subscribe: session.subscribe },
    hidden: listener => {
      const onVisibility = () => { if (document.visibilityState === 'hidden') listener() }
      document.addEventListener('visibilitychange', onVisibility)
      window.addEventListener('pagehide', listener)
      return () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', listener) }
    },
    // Open „Text ändern“ drafts, or those saved with the document that „Text ändern“ has not taken yet or left untouched (ADR-006).
    sourceDrafts: {
      current: () => sourceText.state.phase.kind === 'closed' ? sourceText.keptDrafts ?? session.draft?.sourceDrafts : sourceText.keptDrafts,
      subscribe: listener => { const stops = [sourceText.subscribe(listener), session.subscribe(listener)]; return () => stops.forEach(stop => stop()) },
    },
    preview: () => {
      const pdf = session.pdf
      return pdf ? { key: previewKey(store.state.pages), make: () => firstPagePreview(pdf) } : null
    },
    warn: (problem, kind) => console.warn(recentProblemText(kind), problem),
    // Only while something would be lost: a page without the listener can stay in the back/forward cache.
    unsaved: unsaved => {
      if (unsaved) window.addEventListener('beforeunload', askBeforeUnload)
      else window.removeEventListener('beforeunload', askBeforeUnload)
    },
  }))
  useEffect(() => () => window.removeEventListener('beforeunload', askBeforeUnload), [])
  useSyncExternalStore(device.subscribe, device.getVersion)
  useEffect(() => device.connect(session), [device, session])
  const { recent, loaded, problem, auto, manual, heldForPages, pending } = device.state
  return {
    device,
    drafts: recent, draftsLoaded: loaded, draftsError: problem && recentProblemText(problem), manual, autoSave: auto, heldForPages, savePending: pending,
    saver: device.saver,
    forgetDraft: useCallback((id: string) => device.forget(id), [device]),
    pauseSaving: useCallback(() => device.pause(), [device]),
    reportDraftProblem: useCallback((cause: unknown, kind: RecentProblem) => device.report(cause, kind), [device]),
    persistActiveDraft: useCallback(() => device.persist(), [device]),
    onManualSave: useCallback(() => device.saveNow(), [device]),
    onDraftsMenuOpen: useCallback(() => void device.refresh(), [device]),
  }
}
