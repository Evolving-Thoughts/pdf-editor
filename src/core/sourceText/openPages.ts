// Which pages of „Text ändern“ still hold open changes: drafts of paragraphs, changed and not yet taken over (framework-free).
import { splitKey } from './session'

/** The pages (their ids) with at least one draft. */
export function pagesWithDrafts(draftKeys: Iterable<string>): Set<string> {
  return new Set(Array.from(draftKeys, key => splitKey(key).pageId))
}

/** Whether a page other than the one shown holds an open change: the phone's page switch says so (it has no page rail). */
export function openElsewhere(draftKeys: Iterable<string>, shownPageId: string): boolean {
  for (const pageId of pagesWithDrafts(draftKeys)) if (pageId !== shownPageId) return true
  return false
}
