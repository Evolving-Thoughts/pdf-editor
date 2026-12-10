import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { t } from '../i18n'
import type { DocumentSession } from '../core/documentSession'
import type { EditorStore } from '../core/editorStore'
import { DeviceSave, type RecentProblem } from '../core/persistence/deviceSave'
import { openDraftDb } from '../core/persistence/drafts'

/** The line for each problem with „Zuletzt bearbeitet“ or a save. */
export function recentProblemText(kind: RecentProblem): string {
  const drafts = t.pages.drafts, main = t.app.main
  switch (kind) {
    case 'unavailable': return drafts.unavailable
    case 'listFailed': return drafts.listFailed
    case 'saveFailed': return drafts.saveFailed
    case 'saveFailedRetry': return drafts.saveFailedRetry
    case 'previousNotSaved': return main.previousDraftNotSaved
    case 'newNotSaved': return main.newDraftNotSaved
    case 'notSaved': return main.draftNotSaved
    case 'notDeleted': return main.draftNotDeleted
  }
}

/** Speichern auf dem Gerät (T34.2): the framework-free holder, connected to the document session while the app runs.
 *  `confirmUnsaved` asks whether a document whose save failed may be left anyway. */
export function useDeviceSave(store: EditorStore, session: DocumentSession, confirmUnsaved: () => Promise<boolean>) {
  const [device] = useState(() => new DeviceSave({
    open: openDraftDb, store, draft: () => session.draft, confirmUnsaved,
    pages: { view: () => session.pageView.kind, subscribe: session.subscribe },
    warn: (problem, kind) => console.warn(recentProblemText(kind), problem),
  }))
  useSyncExternalStore(device.subscribe, device.getVersion)
  useEffect(() => device.connect(session), [device, session])
  const { recent, loaded, problem, auto, manual, heldForPages } = device.state
  return {
    device,
    drafts: recent, draftsLoaded: loaded, draftsError: problem && recentProblemText(problem), manual, autoSave: auto, heldForPages,
    saver: device.saver,
    forgetDraft: useCallback((id: string) => device.forget(id), [device]),
    pauseSaving: useCallback(() => device.pause(), [device]),
    reportDraftProblem: useCallback((cause: unknown, kind: RecentProblem) => device.report(cause, kind), [device]),
    persistActiveDraft: useCallback(() => device.persist(), [device]),
    onManualSave: useCallback(() => device.saveNow(), [device]),
    onDraftsMenuOpen: useCallback(() => void device.refresh(), [device]),
  }
}
