import { describe, expect, it } from 'vitest'
import { say } from '../../src/i18n'
import { EditorStore } from '../../src/core/editorStore'
import type { EditorState } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { PreparedRedaction } from '../../src/core/pdf/redactDocument'
import { PENDING_LABELS, PendingRedactions, type PendingPorts } from '../../src/core/pendingRedactions'
import type { Redaction } from '../../src/core/redactions'
import type { SearchFragment } from '../../src/core/search'
import { PageTextCache, type LoadPageText } from '../../src/core/textCache'

const size = { width: 600, height: 800 }
const page: DocumentPage = { id: 'p', name: 'Seite 1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, ...size }, unit: 1, rotation: 0 }
/** One line of evenly wide characters from the top-left, like PDF.js geometry: x 100–190, y from the top 200–220. */
const ibanLine = (): SearchFragment => {
  const text = 'DE12 5001', left = 100, top = 200, width = 10, height = 20
  return { text, quad: [{ x: left, y: top }, { x: left + text.length * width, y: top }, { x: left + text.length * width, y: top + height }, { x: left, y: top + height }] }
}
/** An area in page points (y up). `top`/`bottom` from the top of the page, to read like the line above. */
const area = (id: string, left: number, top: number, right: number, bottom: number, fill: Redaction['fill'] = 'black'): Redaction =>
  ({ id, pageId: 'p', x: left, y: size.height - bottom, width: right - left, height: bottom - top, fill })

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

/** Played page text whose reads wait until released. */
function playedText() {
  let reads = 0, waiting: (() => void)[] = [], held = false
  const cache = new PageTextCache({
    async getSearchText() {
      reads++
      if (held) await new Promise<void>(resolve => waiting.push(resolve))
      return [ibanLine()]
    },
    async getPageSize() { return size },
  })
  return {
    load: cache.text as LoadPageText,
    get reads() { return reads },
    hold() { held = true },
    release() { held = false; const now = waiting; waiting = []; now.forEach(resolve => resolve()) },
  }
}

/** A played dry run and document session. */
function playedPorts(store: EditorStore) {
  const runs: { resolve: (result: PreparedRedaction) => void; signal: AbortSignal; state: EditorState }[] = []
  const applied: string[] = []
  const ports: PendingPorts = {
    prepare(state, signal) {
      return new Promise(resolve => runs.push({ resolve, signal, state }))
    },
    begin: () => {
      const version = store.getVersion()
      return { sameState: () => store.getVersion() === version, finish: () => undefined }
    },
    async applyWithView(command) {
      applied.push(command.label)
      store.dispatch(command)
    },
  }
  const prepared = (): PreparedRedaction => ({
    source: { id: 'redacted', bytes: new ArrayBuffer(1) },
    replacements: (store.state.pages ?? []).map(p => ({ ...p, sourceId: 'redacted', redacted: true })),
    newText: [], plans: [], burned: [],
  })
  return { ports, runs, applied, finishRun: (index = runs.length - 1) => runs[index].resolve(prepared()) }
}

function setUp(marks: Redaction[] = []) {
  const store = new EditorStore()
  store.restore({ overlays: [], pages: [page], pageSources: [], redactions: marks })
  const text = playedText(), played = playedPorts(store)
  const pending = new PendingRedactions(store, played.ports)
  pending.connect()
  pending.showText(text.load)
  return { store, text, played, pending }
}

describe('pending redactions', () => {
  it('goes from marking through measuring, covering, the dry run and applying to undo and repair', async () => {
    const { store, played, pending, text } = setUp()
    // Marked over the lower half of the line: it cuts the line.
    pending.add([area('a', 90, 210, 200, 230)])
    expect(pending.snapshot.area('a')).toEqual({ kind: 'checking' })
    await tick()
    expect(pending.snapshot.area('a')).toMatchObject({ kind: 'measured', cover: 'partial', cut: 'line' })
    expect(pending.snapshot.cut).toEqual({ count: 1, kind: 'line' })

    expect(await pending.cover()).toBe(1)
    expect(store.undoLabel).toBe(PENDING_LABELS.cover)
    await tick()
    expect(pending.snapshot.cut.count).toBe(0)
    expect(pending.snapshot.area(pending.marks[0].id)).toMatchObject({ cover: 'full' })

    pending.confirm(true)
    expect(pending.snapshot.run.phase).toBe('planning')
    played.finishRun()
    await tick()
    expect(pending.snapshot.run.phase).toBe('ready')
    const outcome = await pending.apply()
    expect(outcome).toEqual({ kind: 'applied', newText: [] })
    expect(store.state.redactions).toEqual([])
    expect(store.state.pages?.[0].redacted).toBe(true)
    expect(pending.phase.kind).toBe('ready')

    // From the export: undo, and once the restored pages show, the cut words are covered again in one more step.
    const before = text.reads
    expect(pending.canRepair).toBe(true)
    // The marks come back cutting the line (the earlier „cover“ step was undone only in this played history by replacing them).
    expect(pending.repair()).toBe(true)
    expect(pending.phase.kind).toBe('repairing')
    await tick()
    expect(pending.phase.kind).toBe('repairing')
    pending.showText(playedText().load)
    await tick(); await tick()
    expect(pending.phase).toMatchObject({ kind: 'repaired', grown: 0 })
    expect(say(pending.snapshot.notice!)).toMatch(/rückgängig gemacht/)
    expect(text.reads).toBe(before)
    // Any change ends the note.
    pending.recolor(pending.marks.map(mark => mark.id), 'white')
    expect(pending.phase.kind).toBe('ready')
    expect(pending.snapshot.notice).toBeUndefined()
  })

  it('repairs a cut area after undo by covering it once the restored text is shown', async () => {
    const { store, pending, played } = setUp([area('a', 90, 210, 200, 230)])
    await tick()
    pending.confirm(true)
    played.finishRun()
    await tick()
    await pending.apply()
    pending.repair()
    expect(store.state.redactions).toHaveLength(1)
    pending.showText(playedText().load)
    await tick(); await tick()
    expect(pending.phase).toMatchObject({ kind: 'repaired', grown: 1 })
    expect(store.undoLabel).toBe(PENDING_LABELS.cover)
    expect(say(pending.snapshot.notice!)).toMatch(/1|der Bereich deckt/)
  })

  it('applies while measuring with that measurement, without measuring again', async () => {
    const { store, played, pending, text } = setUp()
    text.hold()
    pending.add([area('a', 90, 210, 200, 230)])
    pending.confirm(true)
    played.finishRun()
    await tick()
    const reads = text.reads
    const applying = pending.apply()
    expect(pending.phase.kind).toBe('applying')
    text.release()
    await applying
    expect(text.reads).toBe(reads)
    expect(store.state.pages?.[0].cut).toBe(1)
  })

  it('drops a measurement when the areas change while it runs', async () => {
    const { pending, text } = setUp()
    text.hold()
    pending.add([area('a', 90, 210, 200, 230)])
    await tick()
    pending.add([area('b', 300, 400, 400, 450)])
    text.release()
    await tick(); await tick()
    expect(pending.snapshot.area('a')).toMatchObject({ kind: 'measured', cover: 'partial' })
    expect(pending.snapshot.area('b')).toMatchObject({ kind: 'measured', cover: 'none' })
  })

  it('starts the dry run again when the document changes during the confirmation, and its old result never applies', async () => {
    const { store, played, pending } = setUp([area('a', 90, 210, 200, 230)])
    pending.confirm(true)
    expect(played.runs).toHaveLength(1)
    pending.recolor(['a'], 'white')
    expect(played.runs[0].signal.aborted).toBe(true)
    expect(played.runs).toHaveLength(2)
    played.finishRun(0)
    await tick()
    expect(pending.snapshot.run.phase).toBe('planning')
    expect(await pending.apply()).toEqual({ kind: 'skipped' })
    played.finishRun(1)
    await tick()
    expect(await pending.apply()).toMatchObject({ kind: 'applied' })
    expect(store.state.redactions).toEqual([])
  })

  it('the fill chosen in the confirmation is the one the dry run redacts with, for every area, and the one applied', async () => {
    // The confirmation's switch recolours every area (RedactionBar onFillAll → recolor of all ids), mixed fills included.
    const { store, played, pending } = setUp([area('a', 90, 210, 200, 230), area('b', 300, 400, 360, 420, 'white')])
    pending.confirm(true)
    expect(played.runs[0].state.redactions?.map(mark => mark.fill)).toEqual(['black', 'white'])
    pending.recolor(pending.marks.map(mark => mark.id), 'white')
    expect(played.runs[0].signal.aborted).toBe(true)
    expect(played.runs[1].state.redactions?.map(mark => mark.fill)).toEqual(['white', 'white'])
    pending.recolor(pending.marks.map(mark => mark.id), 'black')
    const last = played.runs[played.runs.length - 1]
    expect(last.state.redactions?.map(mark => mark.fill)).toEqual(['black', 'black'])
    expect(last.state.redactions?.map(({ id, x, y, width, height }) => ({ id, x, y, width, height }))).toEqual(
      [area('a', 90, 210, 200, 230), area('b', 300, 400, 360, 420)].map(({ id, x, y, width, height }) => ({ id, x, y, width, height })))
    played.finishRun()
    await tick()
    expect(await pending.apply()).toMatchObject({ kind: 'applied' })
    expect(store.state.redactions).toEqual([])
  })

  it('names every intent as one step', async () => {
    const { store, pending } = setUp()
    const page = size
    pending.markText([{ pageId: 'p', size, polygons: [[{ x: 100, y: 200 }, { x: 190, y: 200 }, { x: 190, y: 220 }, { x: 100, y: 220 }]], glyphs: [] }], 'black')
    expect(store.undoLabel).toBe(PENDING_LABELS.mark)
    const [first] = pending.marks
    pending.add([area('b', 300, 400, 400, 450)])
    expect(store.undoLabel).toBe(PENDING_LABELS.mark)
    pending.recolor([first.id], 'white')
    expect(store.undoLabel).toBe(PENDING_LABELS.recolor)
    pending.reshape({ ...pending.marks[1], x: pending.marks[1].x + 5 })
    expect(store.undoLabel).toBe(PENDING_LABELS.move)
    pending.reshape({ ...pending.marks[1], width: 50 })
    expect(store.undoLabel).toBe(PENDING_LABELS.resize)
    expect(pending.moveGroup([first.id, 'b'], { dx: 1000, dy: 0 }, page)).toBe(true)
    expect(store.undoLabel).toBe(PENDING_LABELS.move)
    pending.remove(['b'])
    expect(store.undoLabel).toBe(PENDING_LABELS.remove)
    pending.clear()
    expect(store.undoLabel).toBe(PENDING_LABELS.clear)
    store.undo()
    expect(pending.marks).toHaveLength(1)
  })

  it('moves a group together, stopping together at the edge', () => {
    const { pending } = setUp([area('r1', 10, 10, 30, 20), area('r2', 550, 10, 570, 20), area('r3', 60, 10, 80, 20)])
    pending.moveGroup(['r1', 'r2'], { dx: 50, dy: 0 }, size)
    expect(pending.marks.map(m => m.x)).toEqual([40, 580, 60])
    expect(pending.moveGroup(['r2'], { dx: 50, dy: 0 }, size)).toBe(false)
  })

  it('carries areas onto another page as one named step, measured there like any change', () => {
    const { store, pending } = setUp([area('r1', 10, 10, 30, 20), area('r2', 100, 10, 120, 20)])
    store.state.pages = [page, { ...page, id: 'q', name: 'Seite 2' }]
    expect(pending.carry(['r1'], { pageId: 'q', page: size, at: { x: 200, y: 400 } })).toBe(true)
    expect(say(store.undoLabel as never, 'de')).toBe('Auf Seite 2 verschieben')
    expect(pending.marks.map(m => [m.id, m.pageId, m.x, m.y])).toEqual([['r1', 'q', 200, 390], ['r2', 'p', 100, 780]])
    expect(pending.carry(['r2'], { pageId: 'p', page: size })).toBe(false)
    store.undo()
    expect(pending.marks.map(m => m.pageId)).toEqual(['p', 'p'])
  })

  it('does nothing for intents that change nothing', () => {
    const { store, pending } = setUp([area('a', 10, 10, 30, 20)])
    const version = store.getVersion()
    pending.recolor(['a'], 'black')
    pending.remove(['missing'])
    pending.reshape({ ...pending.marks[0] })
    pending.add([])
    expect(store.getVersion()).toBe(version)
  })

  it('leaves areas on a page without readable text unreadable and does not cover them', async () => {
    const store = new EditorStore()
    store.restore({ overlays: [], pages: [page], pageSources: [], redactions: [area('a', 90, 210, 200, 230)] })
    const pending = new PendingRedactions(store, playedPorts(store).ports)
    pending.connect()
    pending.showText(() => Promise.reject(new Error('kaputt')))
    await tick()
    expect(pending.snapshot.area('a')).toEqual({ kind: 'unreadable' })
    await expect(pending.cover()).rejects.toThrow()
  })
})

describe('T35.2: the repair belongs to its document', () => {
  /** The document session as the pending redactions see it: its generation, the signal and the page view. */
  function documents() {
    const signals = new Set<() => void>(), changes = new Set<() => void>()
    const fake = {
      generation: 0, pagesFailed: false,
      onDocument: (listener: () => void) => { signals.add(listener); return () => { signals.delete(listener) } },
      subscribe: (listener: () => void) => { changes.add(listener); return () => { changes.delete(listener) } },
      takeOver() { fake.generation += 1; signals.forEach(listener => listener()) },
      fail() { fake.pagesFailed = true; changes.forEach(listener => listener()) },
    }
    return fake
  }
  async function repairing(docs: ReturnType<typeof documents>) {
    const store = new EditorStore()
    store.restore({ overlays: [], pages: [page], pageSources: [], redactions: [area('a', 90, 210, 200, 230)] })
    const played = playedPorts(store)
    const pending = new PendingRedactions(store, { ...played.ports, documents: docs })
    pending.connect()
    pending.showText(playedText().load)
    await tick()
    pending.confirm(true)
    played.finishRun()
    await tick()
    await pending.apply()
    expect(pending.repair()).toBe(true)
    return { store, pending }
  }

  it('a document switch during the repair writes nothing into the new document', async () => {
    const docs = documents()
    const { store, pending } = await repairing(docs)
    store.restore({ overlays: [], pages: [page], pageSources: [], redactions: [area('b', 90, 210, 200, 230)] })
    docs.takeOver()
    expect(pending.phase.kind).toBe('ready')
    pending.showText(playedText().load)
    await tick(); await tick()
    expect(store.canUndo).toBe(false)
    expect(store.state.redactions!.map(mark => mark.id)).toEqual(['b'])
    expect(pending.snapshot.notice).toBeUndefined()
  })

  it('a repair checks the generation it began in, even without the signal', async () => {
    const docs = documents()
    const { store, pending } = await repairing(docs)
    store.restore({ overlays: [], pages: [page], pageSources: [], redactions: [area('b', 90, 210, 200, 230)] })
    docs.generation += 1
    pending.showText(playedText().load)
    await tick(); await tick()
    expect(store.canUndo).toBe(false)
    expect(pending.phase.kind).toBe('ready')
  })

  it('a failed page rebuild ends the repair instead of leaving it waiting for ever', async () => {
    const docs = documents()
    const { pending } = await repairing(docs)
    docs.fail()
    expect(pending.phase.kind).toBe('ready')
    pending.confirm(true)
    expect(pending.phase.kind).toBe('confirming')
  })

  it('an open confirmation does not survive a document switch', async () => {
    const docs = documents()
    const store = new EditorStore()
    store.restore({ overlays: [], pages: [page], pageSources: [], redactions: [area('a', 90, 210, 200, 230)] })
    const played = playedPorts(store)
    const pending = new PendingRedactions(store, { ...played.ports, documents: docs })
    pending.connect()
    pending.confirm(true)
    expect(pending.phase.kind).toBe('confirming')
    docs.takeOver()
    expect(pending.phase.kind).toBe('ready')
    expect(played.runs[0].signal.aborted).toBe(true)
  })
})
