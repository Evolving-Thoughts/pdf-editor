import type { DocumentPage } from '../core/pages'
import type { PageTextLock } from './useTextLocks'
import { textLockLabel } from './useTextLocks'
import { t } from '../i18n'

/** Where the rail is seen: while editing, or in „Text ändern“, the only place where locked paragraphs matter (T27.6). */
export type PageMarkMode = 'edit' | 'sourceText'

/** The lock at a page (T26.12): a word under the thumbnail, the sentence in the tooltip and the description.
 *  `word: null` is a sign without a word: paragraphs locked for „Text ändern“, seen while editing (T27.6). Said in the current language. */
export interface PageMark { word: string | null; text: string }

/**
 * Why a page carries a lock: it is redacted (how, as in the panel and the confirmation dialog; said everywhere), or „Text
 * ändern“ must leave paragraphs alone (said only there; while editing a wordless sign, and nothing for a page it cannot touch at
 * all, which a form PDF would show on every page). With a page number the sentence is for the bar button, far from the page.
 */
export function pageMark(page: DocumentPage, lock: PageTextLock | undefined, mode: PageMarkMode, pageNumber?: number): PageMark | null {
  if (page.redacted) {
    return { word: t.pages.marks.redactedWord, text: t.pages.marks.redacted(page.redaction?.as === 'precise', pageNumber) }
  }
  if (!lock) return null
  if (mode === 'sourceText') return { word: t.pages.marks.lockedWord, text: textLockLabel(lock) }
  return lock.kind === 'paragraphs' ? { word: null, text: textLockLabel(lock) } : null
}
