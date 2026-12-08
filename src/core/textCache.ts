// The page text of one loaded document, read from PDF.js once per page and handed out in the forms callers need
// (fragments, visible fragments, glyphs, fill lines, table words). Framework-free (ADR-004).
// A changed document (text taken over, redaction applied, pages edited) is a new handle and so a new cache.
import { fillLines } from './keyboardPlacement'
import { visibleFragments, type SearchFragment } from './search'
import { wordsFromFragments, type TableWord } from './tables/extract'
import { pageGlyphs, type GlyphBox } from './textCover'
import { MessageError, msg } from '../i18n'

/** What the cache asks of a loaded document: the PDF.js handle in the app, played text in tests. 1-based page numbers. */
export interface PageTextSource {
  getSearchText(pageNumber: number): Promise<SearchFragment[]>
  getPageSize(pageNumber: number): Promise<{ width: number; height: number }>
}

/** One page's text. The derived forms are worked out on first use and kept. */
export interface PageText {
  readonly pageIndex: number
  /** In page points. */
  readonly size: { width: number; height: number }
  /** As PDF.js reads them; `data-fragment` in the text layer is an index into this list. */
  readonly fragments: SearchFragment[]
  /** The fragments a reader can see (inside the page, not clipped away), for search. */
  readonly visible: SearchFragment[]
  /** Each drawn character's box, top-left origin. */
  readonly glyphs: GlyphBox[]
  /** The fill lines of the page („____“, „....“), where Enter sets a textbox (T28.1). */
  readonly lines: GlyphBox[]
  /** Words with their boxes, for reading tables. */
  readonly words: TableWord[]
  /** Whether any fragment holds more than white space (a scan has none). */
  readonly hasText: boolean
}

export type LoadPageText = (pageIndex: number) => Promise<PageText>

function lazy<T>(make: () => T): () => T {
  let made: { value: T } | null = null
  return () => (made ??= { value: make() }).value
}

export function pageText(pageIndex: number, fragments: SearchFragment[], size: { width: number; height: number }): PageText {
  const visible = lazy(() => visibleFragments(fragments, size))
  const glyphs = lazy(() => pageGlyphs(fragments, size))
  const lines = lazy(() => fillLines(fragments))
  const words = lazy(() => wordsFromFragments(fragments))
  return {
    pageIndex, size, fragments,
    get visible() { return visible() },
    get glyphs() { return glyphs() },
    get lines() { return lines() },
    get words() { return words() },
    get hasText() { return fragments.some(fragment => fragment.text.trim() !== '') },
  }
}

/** Page texts of one document. Requests for the same page share one read; a failed read is tried again next time. */
export class PageTextCache {
  private readonly pages = new Map<number, Promise<PageText>>()
  private readonly source: PageTextSource
  constructor(source: PageTextSource) { this.source = source }

  /** 0-based page index. */
  readonly text: LoadPageText = pageIndex => {
    let text = this.pages.get(pageIndex)
    if (!text) {
      text = Promise.all([this.source.getSearchText(pageIndex + 1), this.source.getPageSize(pageIndex + 1)])
        .then(([fragments, size]) => pageText(pageIndex, fragments, size))
      this.pages.set(pageIndex, text)
      text.catch(() => { if (this.pages.get(pageIndex) === text) this.pages.delete(pageIndex) })
    }
    return text
  }
}

const caches = new WeakMap<PageTextSource, PageTextCache>()

/** The one cache of a loaded document; a new revision is a new document and starts empty. */
export function textOf(document: PageTextSource): PageTextCache {
  let cache = caches.get(document)
  if (!cache) caches.set(document, (cache = new PageTextCache(document)))
  return cache
}

/** No document open: every read fails. */
export const NO_TEXT: LoadPageText = () => Promise.reject(new MessageError(msg('pages.noDocumentShort')))
