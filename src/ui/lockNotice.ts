import type { TextLocks } from './useTextLocks'
import { t } from '../i18n'

/**
 * The first time in a document an edit locks a paragraph for „Text ändern“, a quiet hint says so, once (T28.4).
 * `unseen`: the document's locks are not known yet; the first ones found are where it starts from, not news.
 * `watching`: locked paragraphs per page as last seen. `said`: the hint was given in this document.
 */
export type LockNotice =
  | { kind: 'unseen' }
  | { kind: 'watching'; locked: ReadonlyMap<string, number> }
  | { kind: 'said' }

export const LOCKS_UNSEEN: LockNotice = { kind: 'unseen' }
/** Where a document starts: without edits nothing is locked, so the first lock is news even before the locks were worked out
 *  once (an edit set within that moment would otherwise count as the start); with edits from a draft the first locks found are. */
export const lockNoticeFor = (hasEdits: boolean): LockNotice => hasEdits ? LOCKS_UNSEEN : { kind: 'watching', locked: new Map() }

/** The next state for the locks found now (null while they are still being worked out), and the page to speak of, if any. */
export function watchLocks(state: LockNotice, locks: TextLocks | null): { state: LockNotice; page: string | null } {
  if (state.kind === 'said' || locks === null) return { state, page: null }
  const locked = new Map([...locks].flatMap(([page, lock]) => lock.kind === 'paragraphs' ? [[page, lock.locked] as const] : []))
  if (state.kind === 'unseen') return { state: { kind: 'watching', locked }, page: null }
  const page = [...locked].find(([id, count]) => count > (state.locked.get(id) ?? 0))?.[0] ?? null
  return page === null ? { state: { kind: 'watching', locked }, page } : { state: { kind: 'said' }, page }
}

/** Whether the hint shows: from the edit that said it (`page`) until it is closed, or until no edit lies on a paragraph any more
 *  (undone, moved away, burned in by „Jetzt endgültig schwärzen“). Locks still being worked out change nothing. */
export function keepsLockNote(shown: boolean, page: string | null, locks: TextLocks | null): boolean {
  if (!shown && page === null) return false
  return locks === null || [...locks.values()].some(lock => lock.kind === 'paragraphs' && lock.locked > 0)
}

/** The hint's sentence; „Mehr dazu“ follows it. */
export const lockNoticeText = (): string => t.app.lockNote.text
