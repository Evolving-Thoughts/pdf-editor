import { useCallback, useEffect, useRef, useState } from 'react'
import type { DocumentSession } from '../core/documentSession'
import type { EditorStore } from '../core/editorStore'
import { DraftSaver } from '../core/persistence/draftSaver'
import { autoSaveStep, NO_AUTO_SAVE, type AutoSave, type AutoSaveEvent } from '../core/persistence/autoSave'
import {
  draftSizeBytes,
  listDrafts,
  openDraftDb,
  type DraftRecord,
  type DraftSummary,
} from '../core/persistence/drafts'

interface ManualSave {
  draftId: string
  version: number
  status: 'saving' | 'saved' | 'error'
}

function draftSummary(record: DraftRecord): DraftSummary {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    sizeBytes: draftSizeBytes(record),
    overlayCount: record.overlays.length,
    pageCount: record.pages?.length,
  }
}

/** Auto-save, manual save and the draft list for the view. */
export function useDraftPersistence(store: EditorStore, session: DocumentSession) {
  const [drafts, setDrafts] = useState<DraftSummary[]>([])
  const [draftsError, setDraftsError] = useState<string | null>(null)
  /** The first list from the database has arrived (or failed), so an empty list really is empty. */
  const [draftsLoaded, setDraftsLoaded] = useState(false)
  const [manualSave, setManualSave] = useState<ManualSave | null>(null)
  const [autoSave, setAutoSave] = useState<AutoSave>(NO_AUTO_SAVE)
  const autoSaveRef = useRef(autoSave)
  const autoSaveDispatch = useCallback((event: AutoSaveEvent) => {
    autoSaveRef.current = autoSaveStep(autoSaveRef.current, event)
    setAutoSave(autoSaveRef.current)
  }, [])
  const manualSaveRequestRef = useRef<object | null>(null)
  const inputEpochRef = useRef(0)
  const [saver] = useState(() => new DraftSaver(openDraftDb, () => store.state, () => session.draft, store.getVersion))

  const rememberDraft = useCallback((record: DraftRecord) => {
    const summary = draftSummary(record)
    setDrafts((current) =>
      [summary, ...current.filter((draft) => draft.id !== summary.id)].sort((a, b) => b.updatedAt - a.updatedAt),
    )
  }, [])

  const reportDraftProblem = useCallback((problem: unknown, message: string) => {
    console.warn(message, problem)
    setDraftsError(message)
  }, [])

  /** Saves still waiting for the current draft will not happen anymore. */
  const pauseSaving = useCallback(() => {
    saver.pause()
    autoSaveDispatch({ type: 'reset' })
    setManualSave(null)
    manualSaveRequestRef.current = null
  }, [autoSaveDispatch, saver])

  const forgetDraft = useCallback((id: string) => {
    setDrafts((current) => current.filter((item) => item.id !== id))
    setDraftsError(null)
  }, [])

  /** Text typed but not yet in the store makes a saved state outdated. */
  const noteInput = useCallback(() => {
    inputEpochRef.current += 1
    setManualSave(current => current?.status === 'saved' ? null : current)
  }, [])

  const persistActiveDraft = useCallback(async () => {
    const draftId = session.draft?.id
    // Opening starts with an empty history: anything in it is a change the person made since.
    const changed = store.canUndo || store.canRedo
    let record: DraftRecord | null
    try {
      record = await saver.save()
    } catch (problem) {
      if (draftId) autoSaveDispatch({ type: 'failed', draftId })
      throw problem
    }
    if (record) {
      rememberDraft(record)
      setDraftsError(null)
      autoSaveDispatch({ type: 'saved', draftId: record.id, changed })
    }
    return record
  }, [autoSaveDispatch, rememberDraft, saver, session, store])

  const onManualSave = useCallback(async () => {
    const draft = session.draft
    if (!draft || (manualSave?.draftId === draft.id && manualSave.status === 'saving')) return
    const request = {}
    manualSaveRequestRef.current = request
    const generation = saver.generation
    const version = store.getVersion()
    const inputEpoch = inputEpochRef.current
    const stillCurrent = () => manualSaveRequestRef.current === request &&
      session.draft?.id === draft.id && saver.generation === generation
    setManualSave({ draftId: draft.id, version, status: 'saving' })
    try {
      // A normal button click blurs the active textarea first, committing its
      // text before persistActiveDraft snapshots and queues this save point.
      const record = await persistActiveDraft()
      if (!stillCurrent()) return
      setManualSave(record && store.getVersion() === version && inputEpochRef.current === inputEpoch
        ? { draftId: draft.id, version, status: 'saved' } : null)
    } catch (problem) {
      if (!stillCurrent()) return
      reportDraftProblem(problem, 'Der Entwurf konnte nicht gespeichert werden. Bitte erneut versuchen.')
      setManualSave({ draftId: draft.id, version, status: 'error' })
    }
  }, [manualSave, persistActiveDraft, reportDraftProblem, saver, session, store])

  const refreshDrafts = useCallback(async () => {
    const list = await saver.queue(listDrafts)
    setDrafts(list)
    setDraftsError(null)
  }, [saver])

  useEffect(() => {
    let cancelled = false
    void saver.queue(listDrafts)
      .then((list) => {
        if (!cancelled) setDrafts(list)
      })
      .catch((problem) => {
        if (!cancelled) reportDraftProblem(problem, 'Gespeicherte Entwürfe sind auf diesem Gerät nicht verfügbar.')
      })
      .finally(() => { if (!cancelled) setDraftsLoaded(true) })
    return () => {
      cancelled = true
    }
  }, [reportDraftProblem, saver])

  const onDraftsMenuOpen = useCallback(() => {
    void (async () => {
      await persistActiveDraft()
      await refreshDrafts()
    })().catch((problem) => reportDraftProblem(problem, 'Die Entwurfsliste konnte nicht aktualisiert werden.'))
  }, [persistActiveDraft, refreshDrafts, reportDraftProblem])

  // Auto-save: every store change (edits, moves, deletes) persists the draft.
  useEffect(() => {
    const unsubscribe = store.subscribe(() => {
      if (!session.draft) return
      // Persistence must never break editing (e.g. private browsing).
      saver.saveSoon(() => void persistActiveDraft().catch((problem) =>
        reportDraftProblem(problem, 'Der Entwurf konnte nicht gespeichert werden.'),
      ))
    })
    return () => {
      unsubscribe()
      saver.stop()
    }
  }, [persistActiveDraft, reportDraftProblem, saver, session, store])

  return {
    drafts, draftsError, draftsLoaded, manualSave, autoSave, saver, forgetDraft, noteInput,
    pauseSaving, reportDraftProblem, persistActiveDraft, onManualSave, onDraftsMenuOpen,
  }
}
