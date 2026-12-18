// The field suggestions of one open document (T39.4): searched page by page, shown, then accepted, changed or put aside.
// Suggestions are no change to the document (like drafts, ADR-006): only accepting one is a command (ADR-002), which the
// caller sends. The state of each page is one explicit type; a search that comes back late for an older document or an
// older state of the page is dropped. Framework-free (ADR-004).
import type { Rect, Suggestion } from './detect'

/** Where a page stands. `key` names what was searched (the page's content as it stood), so a change searches again. */
export type PageSuggestions =
  | { kind: 'searching'; key: string; run: number }
  | { kind: 'ready'; key: string; suggestions: readonly Suggestion[]; found: number }
  | { kind: 'failed'; key: string }

export type FindSuggestions = (pageId: string, signal: AbortSignal) => Promise<Suggestion[]>

const overlaps = (a: Rect, b: Rect) => {
  const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return x > 0 && y > 0 && x * y > 0.5 * Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top))
}

export class FieldSuggestions {
  private pages = new Map<string, PageSuggestions>()
  private readonly running = new Map<string, AbortController>()
  /** Put aside on a page: a later search of it leaves these out. */
  private readonly dismissed = new Map<string, Rect[]>()
  private run = 0
  private readonly listeners = new Set<() => void>()
  private readonly find: FindSuggestions

  constructor(find: FindSuggestions) { this.find = find }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private changed() { this.pages = new Map(this.pages); for (const listener of [...this.listeners]) listener() }

  page(pageId: string): PageSuggestions | undefined { return this.pages.get(pageId) }
  /** Suggestions shown on a page now. */
  shown(pageId: string): readonly Suggestion[] {
    const page = this.pages.get(pageId)
    return page?.kind === 'ready' ? page.suggestions : []
  }
  /** All pages, for a count over the document. */
  get all(): ReadonlyMap<string, PageSuggestions> { return this.pages }

  /** Searches a page unless it was searched (or is being searched) as it stands (`key`). */
  search(pageId: string, key: string): void {
    const now = this.pages.get(pageId)
    if (now && now.key === key) return
    this.running.get(pageId)?.abort()
    const controller = new AbortController(), run = ++this.run
    this.running.set(pageId, controller)
    this.pages.set(pageId, { kind: 'searching', key, run })
    this.changed()
    this.find(pageId, controller.signal).then(found => {
      if (!this.current(pageId, run)) return
      const aside = this.dismissed.get(pageId) ?? []
      const suggestions = found.filter(s => !aside.some(r => overlaps(r, s.rect)))
      this.pages.set(pageId, { kind: 'ready', key, suggestions, found: suggestions.length })
      this.changed()
    }, () => {
      if (!this.current(pageId, run)) return
      this.pages.set(pageId, { kind: 'failed', key })
      this.changed()
    }).finally(() => { if (this.running.get(pageId) === controller) this.running.delete(pageId) })
  }

  private current(pageId: string, run: number) {
    const page = this.pages.get(pageId)
    return page?.kind === 'searching' && page.run === run
  }

  /** Takes one suggestion off its page for the caller to make a field of; null when it is no longer there. `rect`: as adjusted. */
  take(pageId: string, id: string, rect?: Rect): Suggestion | null {
    const page = this.pages.get(pageId)
    if (page?.kind !== 'ready') return null
    const taken = page.suggestions.find(s => s.id === id)
    if (!taken) return null
    this.pages.set(pageId, { ...page, suggestions: page.suggestions.filter(s => s.id !== id) })
    this.changed()
    return rect ? { ...taken, rect } : taken
  }

  /** Takes every suggestion of a page („Alle übernehmen“). */
  takeAll(pageId: string): Suggestion[] {
    const page = this.pages.get(pageId)
    if (page?.kind !== 'ready' || !page.suggestions.length) return []
    this.pages.set(pageId, { ...page, suggestions: [] })
    this.changed()
    return [...page.suggestions]
  }

  /** Puts suggestions aside („Verwerfen“, „Alle verwerfen“ without ids); they do not come back for this page. */
  dismiss(pageId: string, ids?: readonly string[]): void {
    const page = this.pages.get(pageId)
    if (page?.kind !== 'ready') return
    const going = page.suggestions.filter(s => !ids || ids.includes(s.id))
    if (!going.length) return
    this.dismissed.set(pageId, [...this.dismissed.get(pageId) ?? [], ...going.map(s => s.rect)])
    this.pages.set(pageId, { ...page, suggestions: page.suggestions.filter(s => !going.includes(s)) })
    this.changed()
  }

  /** A page that is gone (deleted) or now has fields of its own: no suggestions, nothing running. */
  forget(pageId: string): void {
    this.running.get(pageId)?.abort()
    this.running.delete(pageId)
    if (this.pages.delete(pageId)) this.changed()
  }

  /** No page may get fields now (the output is signed, an XFA form or not yet checked, Gemini review 3): every suggestion goes
   *  and searches running end. What was put aside stays put aside, should suggestions come back. */
  drop(): void {
    for (const controller of this.running.values()) controller.abort()
    this.running.clear()
    this.run++
    if (this.pages.size) { this.pages.clear(); this.changed() }
  }

  /** Another document: everything of this one ends, and its late answers are dropped. */
  reset(): void {
    this.dismissed.clear()
    this.drop()
  }
}
