// Dokument wechseln from the screen: a PDF chosen or dropped, a draft from „Zuletzt bearbeitet“ opened, and a draft deleted
// after asking (docs/unumkehrbare-aktionen.md). The document session decides the switch itself.
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { openFailure } from '../core/pdf/openFailure'
import { browserClaimPorts, DraftClaims } from '../core/persistence/draftClaims'
import { draftOpenFailure } from '../core/persistence/draftOpenFailure'
import { DraftConflictError } from '../core/persistence/drafts'
import type { Workspace } from '../core/workspace'
import { t } from '../i18n'
import type { ConfirmQuestion } from './ConfirmDialog'
import { draftDetails, draftNames } from './draftLabels'
import type { HeldSelection } from './objectFocus'
import type { useDeviceSave } from './useDeviceSave'
import type { useVault } from './useVault'

type DeviceSave = ReturnType<typeof useDeviceSave>

export interface DraftActionsScreen {
  workspace: Workspace<HeldSelection>
  vault: ReturnType<typeof useVault>['vault']
  saving: Pick<DeviceSave, 'device' | 'drafts' | 'saver' | 'forgetDraft' | 'pauseSaving' | 'persistActiveDraft' | 'reportDraftProblem'>
  askConfirm(question: ConfirmQuestion): Promise<boolean>
  askPassword(fileName: string, problem: string | null): Promise<string | null>
  cancelPassword(): void
  setError(text: string | null): void
  setNotice(text: string | null): void
  /** Rises when the start page's list of drafts should take the focus. */
  setFocusRecent: Dispatch<SetStateAction<number>>
}

/** How long a tab asked for its PDF has to save it and let go (encrypting a large PDF takes a few seconds). */
const TAKE_OVER_MS = 15000

export function useDraftActions(inputs: DraftActionsScreen) {
  const { workspace: { session }, vault, saving, askConfirm, askPassword, cancelPassword, setError, setNotice, setFocusRecent } = inputs
  const { device, drafts, saver, forgetDraft, pauseSaving, persistActiveDraft, reportDraftProblem } = saving
  // Ein PDF, ein schreibender Tab: the shown draft is held for as long as it is shown; another tab asks before it opens it.
  const claimsRef = useRef<DraftClaims | null>(null)
  useEffect(() => {
    const { locks, channel } = browserClaimPorts()
    /** Saved here and closed, because the person works on it in another tab now. Closed only once saved: what could not
     *  be saved stays open here (taken without asking: it is saved beside, as soon as it can be). */
    const handOver = async (id: string, taken: boolean, givenUp: () => boolean = () => false) => {
      if (id !== session.activeDraftId) return true
      if (session.busy) return false
      const name = session.draft?.name ?? t.confirm.draftFallbackName
      const saved = await device.handOver()
      if (id !== session.activeDraftId) return true
      if (!saved || session.busy || givenUp()) {
        if (taken) setNotice(t.app.main.takenUnsaved(name))
        return false
      }
      session.close()
      setNotice(t.app.main.handedOver(name))
      return true
    }
    const claims = new DraftClaims(locks, channel, {
      leave: (id, givenUp) => handOver(id, false, givenUp),
      lost: id => void handOver(id, true),
    })
    claimsRef.current = claims
    const follow = () => claims.follow(session.activeDraftId)
    follow()
    const stop = session.subscribe(follow)
    return () => {
      stop()
      claims.dispose()
      if (claimsRef.current === claims) claimsRef.current = null
    }
  }, [device, session, setNotice])
  /** A draft being taken over from another tab: a second click waits for it. */
  const takingOver = useRef(false)

  /** Holds the draft for this tab before it is opened here, asking the other tab for it if needed. False: it stays there. */
  const claimForOpening = useCallback(async (id: string, name: string): Promise<boolean> => {
    const claims = claimsRef.current
    if (!claims || await claims.claim(id) === 'held') return true
    const leave = (problem: string | null) => { claims.unpin(id); setNotice(null); setError(problem); return false }
    if (!await askConfirm({ title: t.confirm.takeOverTitle, subject: t.confirm.takeOverSubject(name), message: t.confirm.takeOverMessage, confirmLabel: t.confirm.takeOverConfirm }))
      return leave(null)
    setNotice(t.app.main.takingOver(name))
    const answer = await claims.takeOver(id, TAKE_OVER_MS)
    if (answer === 'kept') return leave(t.app.main.takeOverKept)
    if (answer === 'taken') return leave(t.app.main.takenByOther)
    if (answer === 'noAnswer') {
      if (!await askConfirm({ title: t.confirm.forceTitle, subject: t.confirm.takeOverSubject(name), message: t.confirm.forceMessage, confirmLabel: t.confirm.forceConfirm }))
        return leave(null)
      await claims.force(id)
    }
    setNotice(null)
    return true
  }, [askConfirm, setError, setNotice])
  const onOpenFile = useCallback(
    async (file: File, madeHere = false) => {
      cancelPassword()
      setError(null)
      setNotice(null)
      try {
        if (!await session.openFile(file, { askPassword, madeHere })) return false
        void persistActiveDraft().catch((problem) => reportDraftProblem(problem, 'newNotSaved'))
        return true
      } catch (problem) {
        setError(openFailure(file.name, problem, session.draft !== null))
        return false
      }
    },
    [askPassword, cancelPassword, persistActiveDraft, reportDraftProblem, session, setError, setNotice],
  )

  const onOpenDraft = useCallback(
    async (id: string) => {
      if (session.loadingDraftId || takingOver.current) return
      setError(null)
      setNotice(null)
      const claims = claimsRef.current
      const name = draftNames(drafts).get(id) ?? t.confirm.draftFallbackName
      if (id !== session.activeDraftId) {
        takingOver.current = true
        try {
          if (!await claimForOpening(id, name)) return
        } finally {
          takingOver.current = false
        }
      }
      try {
        // Locked or reset (also in another tab) while it opens: the decrypted draft does not show (Codex 3, Gemini 15).
        const still = vault.openedAs()
        const outcome = await session.openDraft(id, {
          read: () => saver.load(id),
          still,
        })
        if (outcome === 'missing') {
          forgetDraft(id)
          setError(t.app.main.draftMissing)
        }
      } catch (problem) {
        console.warn('A saved draft did not open', problem)
        setError(draftOpenFailure(name, problem, session.draft !== null))
      } finally {
        // Held on only while it is the shown document.
        claims?.unpin(id)
      }
    },
    [claimForOpening, drafts, forgetDraft, saver, session, setError, setNotice, vault],
  )

  const onDeleteDraft = useCallback(
    async (id: string) => {
      const draft = drafts.find((item) => item.id === id)
      const name = draftNames(drafts).get(id) ?? draft?.name ?? t.confirm.draftFallbackName
      const closes = id === session.activeDraftId
      // Open in another tab: that tab would go on writing it, so it is not removed from here.
      const claims = closes ? null : claimsRef.current
      if (claims && await claims.claim(id) === 'elsewhere') {
        claims.unpin(id)
        setError(t.app.main.deleteElsewhere)
        return false
      }
      try {
        if (draft && !await askConfirm({
          title: t.confirm.deleteDraftTitle,
          subject: t.confirm.deleteDraftSubject(name, draftDetails(draft)),
          message: t.confirm.deleteDraftMessage(closes),
          confirmLabel: t.confirm.deleteDraftConfirm,
          danger: true,
        })) return false
        const isActive = id === session.activeDraftId
        // Only the state the person decided on: their own for the open draft, the listed one otherwise (Codex review 4).
        const remove = () => saver.remove(id, isActive ? 'own' : draft?.revision)
        try {
          if (isActive) {
            const closed = await session.deleteDraft({
              pauseSaving,
              remove,
              // Keeps edits made during the confirmation/DB round trip.
              save: () => void persistActiveDraft().catch((saveProblem) =>
                reportDraftProblem(saveProblem, 'notSaved'),
              ),
            })
            if (!closed) return false
          } else await remove()
          forgetDraft(id)
          setNotice(t.app.main.draftDeleted(name))
          // The document is closed: land on the start page's list of drafts.
          if (isActive) setFocusRecent(count => count + 1)
          return true
        } catch (problem) {
          if (problem instanceof DraftConflictError) {
            // Another tab saved it since: nothing is deleted, the list shows the newer state to decide on again.
            setError(t.app.main.draftChangedNotDeleted)
            void device.load()
          } else reportDraftProblem(problem, 'notDeleted')
          return false
        }
      } finally {
        claims?.unpin(id)
      }
    },
    [askConfirm, device, drafts, forgetDraft, pauseSaving, persistActiveDraft, reportDraftProblem, saver, session, setError, setFocusRecent, setNotice],
  )

  return { onOpenFile, onOpenDraft, onDeleteDraft }
}
