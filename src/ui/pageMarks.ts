import { editHeights, type FoilItem } from '../core/foil'
import { pageSize, type DocumentPage } from '../core/pages'
import type { RailNote } from './PageRail'
import type { PageTextLock, TextLocks } from './useTextLocks'
import { textLockLabel } from './useTextLocks'
import { t } from '../i18n'

/** Where the rail is seen: while editing, or in „Text ändern“, the only place where locked paragraphs matter (T27.6). */
type PageMarkMode = 'edit' | 'sourceText'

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

/**
 * The name of a page's thumbnail button. The lock without a word (T27.6) says in the name what it means, as its tooltip does;
 * a lock with a word is read with the word.
 */
export function railPageName(pageNumber: number, mark: PageMark | undefined): string {
  return mark && mark.word === null ? t.pages.rail.pageWithSign(pageNumber) : t.pages.rail.page(pageNumber)
}

/**
 * What the rail notes beside each page: its edits and how far down they lie, its lock, and while „Text ändern“ is open
 * (`openChanges`: its unchecked paragraphs) the open changes too. The rail notes edits everywhere; what Text ändern must leave
 * alone it says in words only there (T27.6).
 */
export function railNotes(pages: readonly DocumentPage[] | undefined, foil: readonly FoilItem[], locks: TextLocks, openChanges: readonly FoilItem[] | null): Map<number, RailNote> {
  const notes = new Map<number, RailNote>()
  const note = (index: number) => { let n = notes.get(index); if (!n) notes.set(index, (n = {})); return n }
  for (const item of foil) note(item.pageIndex).edits = (notes.get(item.pageIndex)?.edits ?? 0) + 1
  pages?.forEach((page, index) => {
    const mark = pageMark(page, locks.get(page.id), openChanges ? 'sourceText' : 'edit')
    if (mark) note(index).mark = mark
  })
  if (openChanges) for (const item of openChanges) note(item.pageIndex).open = true
  const heights = pages?.map(page => pageSize(page).height) ?? []
  // A changed original text belongs to the whole page: it has no place to mark.
  for (const [index, places] of editHeights(foil.filter(item => item.kind !== 'retext'), heights)) note(index).places = places
  if (openChanges) for (const [index, places] of editHeights(openChanges, heights)) note(index).openPlaces = places
  return notes
}
