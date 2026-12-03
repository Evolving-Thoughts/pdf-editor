/** An unfinished change in the page manager that has to be applied or cancelled first. */
export type PendingPageChange = 'crop' | 'a4' | 'delete'

export interface LockState {
  /** Pages are being rebuilt after a page operation. */
  pageBusy: boolean
  pendingPageChange: PendingPageChange | null
  redactionsPending: boolean
  pagesOpen: boolean
  hasPages: boolean
}

export type LockedAction = 'export' | 'managePages' | 'leavePages' | 'documentDialog' | 'otherView' | 'search' | 'history'

/** Why an action is unavailable right now, in words for the user; null means available. */
export type LockReason = string | null

const PENDING: Record<PendingPageChange, string> = {
  crop: 'Zuerst den Zuschnitt anwenden oder abbrechen.',
  a4: 'Zuerst die A4-Umstellung anwenden oder abbrechen.',
  delete: 'Zuerst das Löschen bestätigen oder abbrechen.',
}

const BLOCKED_BY_PENDING = new Set<LockedAction>(['export', 'documentDialog', 'otherView', 'search', 'history'])
const BLOCKED_BY_REDACTION = new Set<LockedAction>(['export', 'managePages', 'documentDialog', 'otherView'])

/** One answer for every locked control, so the same situation always reads the same. */
export function lockReason(state: LockState, action: LockedAction): LockReason {
  if (state.pageBusy) return 'Die Seiten werden gerade aktualisiert. Gleich wieder verfügbar.'
  if (state.pendingPageChange && BLOCKED_BY_PENDING.has(action)) return PENDING[state.pendingPageChange]
  if (state.redactionsPending && BLOCKED_BY_REDACTION.has(action))
    return action === 'export'
      ? 'Zum Exportieren zuerst die Schwärzung anwenden oder verwerfen.'
      : 'Zuerst die vorgemerkte Schwärzung anwenden oder verwerfen.'
  if (state.pagesOpen && action === 'documentDialog') return 'Zuerst die Seitenverwaltung schließen.'
  if (action === 'export' && !state.hasPages) return 'Das Dokument hat keine Seiten.'
  return null
}
