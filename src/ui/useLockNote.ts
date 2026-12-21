// T28.4: the first edit that locks a paragraph in this document is said once, quietly, and goes by itself after a while.
import { useCallback, useEffect } from 'react'
import type { Workspace } from '../core/workspace'
import { keepsLockNote, lockNoticeFor, watchLocks, type LockNotice } from './lockNotice'
import type { HeldSelection } from './objectFocus'
import { useDocumentState } from './useDocumentState'
import type { TextLocks } from './useTextLocks'

/** How long the hint after the first lock stays when left alone (T28.4); a close button and „Mehr dazu“ end it sooner. */
const LOCK_NOTE_MS = 12000

/** `locks`: as far as known (`known`); unknown locks are not watched yet. */
export function useLockNote(workspace: Workspace<HeldSelection>, { locks, known }: { locks: TextLocks; known: boolean }) {
  const { session, store, views } = workspace
  // `state` null: nothing seen yet in this document; the first locks seen decide where the watch starts.
  const [lockWatch, setLockWatch] = useDocumentState<{ locks: TextLocks | null; state: LockNotice | null; shown: boolean }>(session, { locks: null, state: null, shown: false })
  const seenLocks = known ? locks : null
  if (lockWatch.locks !== seenLocks) {
    const next = watchLocks(lockWatch.state ?? lockNoticeFor(store.state.overlays.length > 0 || !!store.state.redactions?.length), seenLocks)
    setLockWatch({ locks: seenLocks, state: next.state, shown: keepsLockNote(lockWatch.shown, next.page, seenLocks) })
  }
  // „Text ändern“ shows the locks itself: opening it ends the note.
  if (views.main === 'sourceText' && lockWatch.shown) setLockWatch(watch => ({ ...watch, shown: false }))
  const shown = lockWatch.shown
  const close = useCallback(() => setLockWatch(watch => ({ ...watch, shown: false })), [setLockWatch])
  useEffect(() => {
    if (!shown) return
    const timer = window.setTimeout(close, LOCK_NOTE_MS)
    return () => window.clearTimeout(timer)
  }, [shown, close])
  return { shown, close }
}
