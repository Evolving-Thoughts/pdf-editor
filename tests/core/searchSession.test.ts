import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorState, Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { SearchFragment, SearchHit } from '../../src/core/search'
import { SearchSession, type SearchSource } from '../../src/core/searchSession'
import { redactionMarks } from '../../src/core/textRedaction'

const size = { width: 600, height: 800 }
const page = (id: string): DocumentPage => ({ id, name: id, sourceId: 'o', sourceIndex: 0, box: { x: 0, y: 0, ...size }, unit: 1, rotation: 0 })
/** One line of page text at a height (screen points, y down), 6 pt per letter. */
const line = (text: string, top: number): SearchFragment =>
  ({ text, breakAfter: true, quad: [{ x: 50, y: top }, { x: 50 + 6 * text.length, y: top }, { x: 50 + 6 * text.length, y: top + 12 }, { x: 50, y: top + 12 }] })
/** A document whose pages answer when `open` lets them; by default at once. */
function documentOf(pages: SearchFragment[][], open: (page: number) => Promise<void> = async () => {}): SearchSource {
  return { pageCount: pages.length, text: async index => { await open(index); return { size, visible: pages[index] } } }
}

let state: EditorState, listeners: Set<() => void>, saved: boolean[], jumps: SearchHit[], search: SearchSession
const store = { get state() { return state }, subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } } }
const change = (next: Partial<EditorState>) => { state = { ...state, ...next }; listeners.forEach(listener => listener()) }
const ready = () => vi.waitFor(() => expect(search.state.index.kind).toBe('ready'))
const box = (text: string): Textbox => ({ id: 't', pageId: 'a', x: 50, y: 300, text, font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false })

const doc = documentOf([
  [line('Miete und Vermietet', 100), line('die Miete', 200)],
  [line('Mieterin zahlt Miete', 100)],
])

beforeEach(() => {
  state = { overlays: [], pages: [page('a'), page('b')], redactions: [] }
  listeners = new Set()
  saved = []
  jumps = []
  search = new SearchSession({ store, wholeWords: { load: () => false, save: on => { saved.push(on) } } })
  search.onJump(hit => jumps.push(hit))
})

describe('Suche als Sitzung (T34.4)', () => {
  it('a new query jumps to its first hit; an edit elsewhere moves the marks, not the view', async () => {
    search.show(doc)
    await ready()
    search.setQuery('miete')
    expect(search.state.hits).toHaveLength(5)
    expect(jumps).toHaveLength(1)
    expect(jumps[0]).toBe(search.state.hits[0])
    change({ overlays: [box('nichts davon')] })
    expect(jumps).toHaveLength(1)
    search.move(1)
    expect(search.state.active).toBe(1)
    expect(jumps).toHaveLength(2)
    search.move(-2)
    expect(search.state.active).toBe(4)
  })

  it('„Nur ganze Wörter“ always jumps to the new first hit, even when the first was active (E4)', async () => {
    search.show(doc)
    await ready()
    search.setQuery('miete')
    expect(search.state.active).toBe(0)
    search.setWholeWords(true)
    expect(saved).toEqual([true])
    expect(search.state.hits.map(hit => hit.pageIndex)).toEqual([0, 0, 1])
    expect(search.state.active).toBe(0)
    expect(jumps).toHaveLength(2)
    expect(jumps[1]).toBe(search.state.hits[0])
    // And back again from a later hit: the first one again.
    search.move(2)
    search.setWholeWords(false)
    expect(search.state.active).toBe(0)
    expect(jumps.at(-1)).toBe(search.state.hits[0])
  })

  it('the active hit stays within the hits when they get fewer, and the view follows it', async () => {
    state = { ...state, overlays: [box('Miete Miete Miete')] }
    search.show(documentOf([[], []]))
    await ready()
    search.setQuery('miete')
    search.move(2)
    expect(search.state.active).toBe(2)
    const before = jumps.length
    change({ overlays: [box('Miete')] })
    expect(search.state.hits).toHaveLength(1)
    expect(search.state.active).toBe(0)
    expect(jumps).toHaveLength(before + 1)
    change({ overlays: [box('nichts')] })
    expect(search.state.hits).toEqual([])
    expect(search.state.active).toBe(0)
    expect(search.activeHit).toBeUndefined()
  })

  it('a document that changes while it is indexed: the old index is dropped, the new one counts', async () => {
    let letGo!: () => void
    const slow = documentOf([[line('alt Miete', 100)], [line('alt', 100)]], page => page === 1 ? new Promise(resolve => { letGo = resolve }) : Promise.resolve())
    search.show(slow)
    await vi.waitFor(() => expect(letGo).toBeDefined())
    const next = documentOf([[line('neu Miete', 100)]])
    search.show(next)
    await ready()
    letGo()
    await Promise.resolve()
    search.setQuery('alt')
    expect(search.state.hits).toEqual([])
    search.setQuery('neu')
    expect(search.state.hits).toHaveLength(1)
    expect(search.state.index.kind === 'ready' && search.state.index.source).toBe(next)
  })

  it('all hits already marked: nothing is open, and both buttons say why', async () => {
    search.show(doc)
    await ready()
    search.setQuery('miete')
    search.setWholeWords(true)
    expect(search.redaction()).toMatchObject({ all: null, one: null })
    search.redact(search.redaction().open, targets => {
      const added = redactionMarks(state.redactions ?? [], targets, 'black')
      change({ redactions: [...(state.redactions ?? []), ...added] })
      return added.length
    })
    expect(search.state.marked).toEqual({ query: 'miete', count: 3 })
    expect(search.redaction()).toMatchObject({ open: [], all: 'allMarked', one: 'alreadyMarked' })
  })

  it('„n Bereiche vorgemerkt“ goes once the areas are applied, undone or changed', async () => {
    search.show(doc)
    await ready()
    search.setQuery('miete')
    const mark = () => search.redact(search.redaction().open, targets => {
      const added = redactionMarks(state.redactions ?? [], targets, 'black')
      change({ redactions: [...(state.redactions ?? []), ...added] })
      return added.length
    })
    mark()
    expect(search.state.marked).not.toBeNull()
    change({ redactions: [] })
    expect(search.state.marked).toBeNull()
    mark()
    expect(search.state.marked).not.toBeNull()
  })

  it('hits only in textboxes cannot be marked from the search', async () => {
    state = { ...state, overlays: [box('Miete')] }
    search.show(documentOf([[], []]))
    await ready()
    search.setQuery('miete')
    expect(search.redaction()).toMatchObject({ open: [], inTextboxes: 1, all: 'onlyTextboxes', one: 'inTextbox' })
  })

  it('closing forgets the query but keeps the index; Dokument wechseln forgets both', async () => {
    const signal = new Set<() => void>()
    search = new SearchSession({ store, wholeWords: { load: () => true, save: () => {} }, documents: { onDocument: listener => { signal.add(listener); return () => signal.delete(listener) } } })
    expect(search.state.wholeWords).toBe(true)
    search.show(doc)
    await ready()
    search.setQuery('miete')
    search.close()
    expect(search.state).toMatchObject({ query: '', hits: [], index: { kind: 'ready' } })
    search.setQuery('miete')
    signal.forEach(listener => listener())
    expect(search.state).toMatchObject({ query: '', hits: [], index: { kind: 'none' } })
  })
})
