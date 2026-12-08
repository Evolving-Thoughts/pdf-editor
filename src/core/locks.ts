/** An unfinished change in the page manager that has to be applied or cancelled first. */
export type PendingPageChange = 'crop' | 'a4' | 'delete'

export interface LockState {
  /** Pages are being rebuilt after a page operation. */
  pageBusy: boolean
  pendingPageChange: PendingPageChange | null
  redactionsPending: boolean
  pagesOpen: boolean
  hasPages: boolean
  /** „Folie abheben“: the original is shown and nothing may change. */
  lifted: boolean
}

/** `tools`: the bar's tools and „Mehr“. `highlightFields`: „Felder hervorheben“ in the phone's file menu. */
export type LockedAction = 'export' | 'managePages' | 'leavePages' | 'documentDialog' | 'otherView' | 'search' | 'history' | 'tools' | 'highlightFields'

/** Why an action is unavailable right now, in words for the user; null means available. */
export type LockReason = string | null

const PENDING: Record<PendingPageChange, string> = {
  crop: 'Zuerst den Zuschnitt anwenden oder abbrechen.',
  a4: 'Zuerst die A4-Umstellung anwenden oder abbrechen.',
  delete: 'Zuerst das Löschen bestätigen oder abbrechen.',
}

const BLOCKED_BY_PENDING = new Set<LockedAction>(['export', 'documentDialog', 'otherView', 'search', 'history'])
const BLOCKED_BY_LIFT = new Set<LockedAction>(['tools', 'managePages', 'documentDialog', 'otherView', 'history', 'highlightFields'])
const BLOCKED_BY_REDACTION = new Set<LockedAction>(['export', 'managePages', 'documentDialog', 'otherView'])

/** One answer for every locked control, so the same situation always reads the same. */
export function lockReason(state: LockState, action: LockedAction): LockReason {
  if (state.pageBusy) return 'Die Seiten werden gerade aktualisiert. Gleich wieder verfügbar.'
  if (state.lifted && BLOCKED_BY_LIFT.has(action)) return 'Die Folie ist abgehoben. Zum Bearbeiten wieder auflegen (Esc).'
  if (state.pendingPageChange && BLOCKED_BY_PENDING.has(action)) return PENDING[state.pendingPageChange]
  if (state.redactionsPending && BLOCKED_BY_REDACTION.has(action))
    return action === 'export'
      ? 'Zum Exportieren zuerst die Schwärzung anwenden oder verwerfen.'
      : 'Zuerst die vorgemerkte Schwärzung anwenden oder verwerfen.'
  if (state.pagesOpen && action === 'documentDialog') return 'Zuerst die Seitenverwaltung schließen.'
  if (action === 'export' && !state.hasPages) return 'Das Dokument hat keine Seiten.'
  return null
}
