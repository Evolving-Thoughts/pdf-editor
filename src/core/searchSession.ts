// The search as a session (T34.4): its index of the page text, the query and „Nur ganze Wörter“, the hits and the active one,
// where the view jumps, and what is still open for redaction. SearchWindow draws it, PageView reads the hits. Framework-free
// (ADR-004); the page text and the font measurement are ports.
import type { DocumentSwitch } from './documentSwitch'
import { textboxGroups, type MeasureLine } from './foilSearch'
import type { EditorState } from './model'
import type { Redaction } from './redactions'
import { searchDocument, type SearchFragment, type SearchGroup, type SearchHit } from './search'
import { pageGlyphs, type GlyphBox } from './textCover'
import { redactionMarks, type RedactionTarget } from './textRedaction'
import type { WordKeep } from './initials'

type Size = { width: number; height: number }

/** The text of one document, page by page: what the search indexes. Another object is another document. */
export interface SearchSource {
  pageCount: number
  text(pageIndex: number): Promise<{ size: Size; visible: SearchFragment[] }>
}

/** The index of the shown document's page text. */
type SearchIndex =
  | { kind: 'none' }
  | { kind: 'loading'; source: SearchSource }
  | { kind: 'ready'; source: SearchSource; groups: SearchGroup[]; sizes: Size[]; glyphs: GlyphBox[][] }
  | { kind: 'failed'; source: SearchSource }

interface SearchState {
  index: SearchIndex
  query: string
  wholeWords: boolean
  hits: SearchHit[]
  /** The active hit's place, within the hits (0 without hits). */
  active: number
  /** The last redaction from the search, for its query. */
  marked: { query: string; count: number } | null
}

/** Why one hit, or all of them, cannot be marked from the search: a textbox's text, already marked, or only textboxes found. */
type RedactOneBlock = 'inTextbox' | 'alreadyMarked' | null
type RedactAllBlock = 'allMarked' | 'onlyTextboxes' | null
interface SearchRedaction {
  /** Hits of the PDF's text that no pending area covers yet. */
  open: SearchHit[]
  inTextboxes: number
  inWords: number
  one: RedactOneBlock
  all: RedactAllBlock
}

export interface SearchPorts {
  store: { readonly state: EditorState; subscribe(listener: () => void): () => void }
  /** How the editor's fonts draw a textbox's line; without it, lines are as wide as their area estimates. */
  measure?: MeasureLine
  wholeWords: { load(): boolean; save(on: boolean): void }
  documents?: Pick<DocumentSwitch, 'onDocument'>
}

const NO_STATE: SearchState = { index: { kind: 'none' }, query: '', wholeWords: false, hits: [], active: 0, marked: null }

export class SearchSession {
  state: SearchState
  private version = 0
  private listeners = new Set<() => void>()
  private jumpListeners = new Set<(hit: SearchHit) => void>()
  /** The raw active place: kept while hits come and go, clamped into `state.active`. */
  private wanted = 0
  /** Rises with every new query, step and change of „Nur ganze Wörter“: the view jumps when it is new for a hit. */
  private intent = 0
  private jumped: string | null = null
  private foil: Pick<EditorState, 'overlays' | 'pages' | 'redactions'> | null = null

  private readonly ports: SearchPorts

  constructor(ports: SearchPorts) {
    this.ports = ports
    this.state = { ...NO_STATE, wholeWords: ports.wholeWords.load() }
    ports.store.subscribe(() => this.foilChanged())
    ports.documents?.onDocument(() => this.forget())
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getVersion = () => this.version
  /** Where the view jumps: a new query, another hit, or „Nur ganze Wörter“ changed. Edits elsewhere only move the marks. */
  onJump(listener: (hit: SearchHit) => void) {
    this.jumpListeners.add(listener)
    return () => { this.jumpListeners.delete(listener) }
  }

  get activeHit(): SearchHit | undefined { return this.state.hits[this.state.active] }

  /** Searches this document: indexes its text once, in page order. An index of another document that ends later is dropped. */
  show(source: SearchSource) {
    const { index } = this.state
    if (index.kind !== 'none' && index.source === source && index.kind !== 'failed') return
    this.update({ index: { kind: 'loading', source } })
    void this.indexPages(source)
  }

  /** The window closed: query, hits and the last redaction go; the index stays for this document. */
  close() {
    this.wanted = 0
    this.jumped = null
    this.update({ query: '', marked: null })
  }

  setQuery(query: string) {
    this.wanted = 0
    this.intent += 1
    this.update({ query })
  }

  /** E4: the view always goes to the new first hit, even when the first one was active before. */
  setWholeWords(on: boolean) {
    this.ports.wholeWords.save(on)
    this.wanted = 0
    this.intent += 1
    this.update({ wholeWords: on })
  }

  move(step: number) {
    const count = this.state.hits.length
    if (!count) return
    this.wanted = (this.state.active + step + count) % count
    this.intent += 1
    this.update({})
  }

  /** What is still open for redaction, and why marking is not possible. `keep`: how a hit would be marked (T39.12). */
  redaction(keep: WordKeep = 'whole'): SearchRedaction {
    const { hits } = this.state, active = this.activeHit
    const textHits = hits.filter(hit => !hit.textbox)
    const marks = this.foil?.redactions ?? []
    const open = textHits.filter(hit => this.stillOpen(hit, marks, keep))
    return {
      open, inTextboxes: hits.length - textHits.length, inWords: open.filter(hit => hit.inWord).length,
      one: active?.textbox ? 'inTextbox' : active && !open.includes(active) ? 'alreadyMarked' : null,
      all: open.length ? null : textHits.length ? 'allMarked' : 'onlyTextboxes',
    }
  }

  /** Marks the chosen hits through `redact` (one command); remembers how many areas it added for this query. */
  redact(chosen: readonly SearchHit[], redact: (targets: RedactionTarget[]) => number, keep: WordKeep = 'whole') {
    const added = redact(chosen.flatMap(hit => this.targets(hit, keep)))
    if (added) this.update({ marked: { query: this.state.query, count: added } })
  }

  /** Pages without any text: mostly scans, the search cannot see into the picture. */
  blankPages(): number {
    const { index } = this.state
    return index.kind === 'ready' ? index.groups.filter(group => !group.fragments.some(fragment => fragment.text.trim())).length : 0
  }

  private async indexPages(source: SearchSource) {
    const groups: SearchGroup[] = [], sizes: Size[] = []
    const current = () => { const { index } = this.state; return index.kind === 'loading' && index.source === source }
    try {
      // One page after the other, so not every page asks the worker at once.
      for (let page = 0; page < source.pageCount; page++) {
        if (!current()) return
        const text = await source.text(page)
        sizes.push(text.size)
        groups.push({ pageIndex: page, fragments: text.visible })
      }
      if (!current()) return
      const glyphs = groups.map(group => pageGlyphs(group.fragments, sizes[group.pageIndex]))
      this.update({ index: { kind: 'ready', source, groups, sizes, glyphs } })
    } catch {
      if (current()) this.update({ index: { kind: 'failed', source } })
    }
  }

  private targets(hit: SearchHit, keep: WordKeep = 'whole'): RedactionTarget[] {
    const { index } = this.state, page = this.foil?.pages?.[hit.pageIndex]
    if (index.kind !== 'ready' || !page) return []
    const size = index.sizes[hit.pageIndex]
    return size ? [{ pageId: page.id, size, polygons: hit.polygons, glyphs: index.glyphs[hit.pageIndex], ...(keep === 'initials' ? { keep } : {}) }] : []
  }

  private stillOpen(hit: SearchHit, marks: readonly Redaction[], keep: WordKeep) {
    return redactionMarks(marks, this.targets(hit, keep), 'black').length > 0
  }

  private foilChanged() {
    const { overlays, pages, redactions } = this.ports.store.state, last = this.foil
    if (last && last.overlays === overlays && last.pages === pages && last.redactions === redactions) return
    // Applied, undone or changed: „n Bereiche vorgemerkt“ speaks of areas that are no longer there like that.
    if (last && last.redactions !== redactions && this.state.marked) this.state = { ...this.state, marked: null }
    // Without a query no hit can change: nothing to tell.
    if (!this.state.query.trim()) { this.foil = { overlays, pages, redactions }; return }
    this.update({})
  }

  /** Dokument wechseln: nothing of the old document's search stays. */
  private forget() {
    this.wanted = 0
    this.jumped = null
    this.update({ index: { kind: 'none' }, query: '', marked: null })
  }

  private update(change: Partial<SearchState>) {
    const next = { ...this.state, ...change }
    const { overlays, pages, redactions } = this.ports.store.state
    this.foil = { overlays, pages, redactions }
    const { index } = next
    next.hits = index.kind === 'ready' && next.query.trim()
      ? searchDocument([...index.groups, ...textboxGroups(overlays, index.sizes, pages ?? [], this.ports.measure)], next.query, { wholeWords: next.wholeWords })
      : []
    next.active = next.hits.length ? Math.min(this.wanted, next.hits.length - 1) : 0
    this.state = next
    this.version += 1
    this.listeners.forEach(listener => listener())
    this.jumpIfNew()
  }

  private jumpIfNew() {
    const hit = this.activeHit
    const key = hit ? `${this.intent}:${this.state.active}` : null
    if (hit && key !== this.jumped) this.jumpListeners.forEach(listener => listener(hit))
    this.jumped = key
  }
}
