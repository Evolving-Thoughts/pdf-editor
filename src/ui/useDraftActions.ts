// Dokument wechseln from the screen: a PDF chosen or dropped, a draft from „Zuletzt bearbeitet“ opened, and a draft deleted
// after asking (docs/unumkehrbare-aktionen.md). The document session decides the switch itself.
import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { LeaveFailedError } from '../core/documentSwitch'
import { leaveFailure, openFailure } from '../core/pdf/openFailure'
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

export function useDraftActions(inputs: DraftActionsScreen) {
  const { workspace: { session }, vault, saving, askConfirm, askPassword, cancelPassword, setError, setNotice, setFocusRecent } = inputs
  const { device, drafts, saver, forgetDraft, pauseSaving, persistActiveDraft, reportDraftProblem } = saving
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
      if (session.loadingDraftId) return
      setError(null)
      setNotice(null)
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
        setError(problem instanceof LeaveFailedError ? leaveFailure() : t.app.main.draftNotOpened)
      }
    },
    [forgetDraft, saver, session, setError, setNotice, vault],
  )

  const onDeleteDraft = useCallback(
    async (id: string) => {
      const draft = drafts.find((item) => item.id === id)
      const name = draftNames(drafts).get(id) ?? draft?.name ?? t.confirm.draftFallbackName
      const closes = id === session.activeDraftId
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
    },
    [askConfirm, device, drafts, forgetDraft, pauseSaving, persistActiveDraft, reportDraftProblem, saver, session, setError, setFocusRecent, setNotice],
  )

  return { onOpenFile, onOpenDraft, onDeleteDraft }
}
