import { expect, test } from 'vitest'
import { LOCKS_UNSEEN, keepsLockNote, lockNoticeFor, watchLocks } from '../../src/ui/lockNotice'
import type { PageTextLock, TextLocks } from '../../src/ui/useTextLocks'

const locks = (entries: [string, PageTextLock][]): TextLocks => new Map(entries)
const paragraphs = (locked: number, total = 3): PageTextLock => ({ kind: 'paragraphs', locked, total })

test('the locks found when a document opens are where it starts from: they are not news (T28.4)', () => {
  const opened = watchLocks(LOCKS_UNSEEN, locks([['p1', paragraphs(2)]]))
  expect(opened.page).toBeNull()
  expect(opened.state).toEqual({ kind: 'watching', locked: new Map([['p1', 2]]) })
})

test('until the locks of the document are known, nothing is said and nothing is learned', () => {
  expect(watchLocks(LOCKS_UNSEEN, null)).toEqual({ state: LOCKS_UNSEEN, page: null })
})

test('an edit that locks one more paragraph is said once, with its page; after that never again in this document', () => {
  const watching = watchLocks(LOCKS_UNSEEN, locks([])).state
  const placed = watchLocks(watching, locks([['p2', paragraphs(1)]]))
  expect(placed).toEqual({ state: { kind: 'said' }, page: 'p2' })
  expect(watchLocks(placed.state, locks([['p2', paragraphs(2)], ['p3', paragraphs(1)]]))).toEqual({ state: { kind: 'said' }, page: null })
})

test('fewer locks, the same locks or a page „Text ändern“ cannot touch at all are no news; the count follows', () => {
  const watching = watchLocks(LOCKS_UNSEEN, locks([['p1', paragraphs(2)]])).state
  const fewer = watchLocks(watching, locks([['p1', paragraphs(1)]]))
  expect(fewer).toEqual({ state: { kind: 'watching', locked: new Map([['p1', 1]]) }, page: null })
  expect(watchLocks(fewer.state, locks([['p1', paragraphs(1)], ['p2', { kind: 'page', text: 'Formular' }]])).page).toBeNull()
  // Back to two after one less: that is a new lock again.
  expect(watchLocks(fewer.state, locks([['p1', paragraphs(2)]])).page).toBe('p1')
})

test('a document opened without edits has nothing locked yet: the first lock is news even before the locks were worked out once', () => {
  // The edit came within the moment the locks are first worked out: without this, it would have been taken for the start.
  const fresh = lockNoticeFor(false)
  expect(watchLocks(fresh, locks([['p1', paragraphs(1)]])).page).toBe('p1')
  // With edits from a draft, the first locks found are the start.
  expect(lockNoticeFor(true)).toBe(LOCKS_UNSEEN)
})

test('the note goes once nothing lies on text any more, e.g. after the redaction is applied; until the locks are known it stays', () => {
  expect(keepsLockNote(true, null, locks([]))).toBe(false)
  expect(keepsLockNote(true, null, locks([['p1', { kind: 'page', text: 'Geschwärzt' }]]))).toBe(false)
  expect(keepsLockNote(true, null, locks([['p1', paragraphs(1)]]))).toBe(true)
  expect(keepsLockNote(true, null, null)).toBe(true)
  expect(keepsLockNote(false, 'p1', locks([['p1', paragraphs(1)]]))).toBe(true)
  expect(keepsLockNote(false, null, locks([['p1', paragraphs(1)]]))).toBe(false)
})
