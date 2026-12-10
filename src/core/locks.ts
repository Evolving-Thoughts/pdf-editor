import { msg, type Msg } from '../i18n'

/** An unfinished change in the page manager that has to be applied, cancelled or waited for first. */
export type PendingPageChange = 'crop' | 'a4' | 'delete' | 'extract' | 'insert'

/** What the viewer shows of the page set (T35.2): the pages shown, a rebuild after a page change, or a rebuild that failed. */
export type PageViewKind = 'shown' | 'building' | 'failed'

export interface LockState {
  pages: PageViewKind
  pendingPageChange: PendingPageChange | null
  redactionsPending: boolean
  pagesOpen: boolean
  hasPages: boolean
  /** „Folie abheben“: the original is shown and nothing may change. */
  lifted: boolean
}

/** `tools`: the bar's tools and „Mehr“. `highlightFields`: „Felder hervorheben“ in the phone's file menu. */
export type LockedAction = 'export' | 'managePages' | 'leavePages' | 'documentDialog' | 'otherView' | 'search' | 'history' | 'tools' | 'highlightFields'

/** Why an action is unavailable right now, as a text the interface says; null means available. */
export type LockReason = Msg | null

const PENDING: Record<PendingPageChange, Msg> = {
  crop: msg('lock.crop'),
  a4: msg('lock.a4'),
  delete: msg('lock.delete'),
  extract: msg('lock.extract'),
  insert: msg('lock.insert'),
}

const BLOCKED_BY_PENDING = new Set<LockedAction>(['export', 'documentDialog', 'otherView', 'search', 'history'])
const BLOCKED_BY_LIFT = new Set<LockedAction>(['tools', 'managePages', 'documentDialog', 'otherView', 'history', 'highlightFields'])
const BLOCKED_BY_REDACTION = new Set<LockedAction>(['export', 'managePages', 'documentDialog', 'otherView'])

/** One answer for every locked control, so the same situation always reads the same. */
export function lockReason(state: LockState, action: LockedAction): LockReason {
  // A failed rebuild never locks undo and redo: they lead back to pages that can be shown (T35.2).
  if (state.pages === 'failed') return action === 'history' ? null : msg('lock.pagesFailed')
  if (state.pages === 'building') return msg('lock.pageBusy')
  if (state.lifted && BLOCKED_BY_LIFT.has(action)) return msg('lock.lifted')
  if (state.pendingPageChange && BLOCKED_BY_PENDING.has(action)) return PENDING[state.pendingPageChange]
  if (state.redactionsPending && BLOCKED_BY_REDACTION.has(action))
    return action === 'export'
      ? msg('lock.redactionBeforeExport')
      : msg('lock.redactionPending')
  if (state.pagesOpen && action === 'documentDialog') return msg('lock.pagesOpen')
  if (action === 'export' && !state.hasPages) return msg('lock.noPages')
  return null
}
