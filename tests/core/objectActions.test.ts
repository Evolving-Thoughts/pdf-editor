import { describe, expect, it } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import type { CommentOverlay, EditorState, ImageOverlay, Overlay, ShapeOverlay, Stroke, Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import { PendingRedactions, type PendingPorts } from '../../src/core/pendingRedactions'
import { createRedaction, type Redaction } from '../../src/core/redactions'
import { redactionMarks } from '../../src/core/textRedaction'
import { PageObjects, type AfterAction } from '../../src/core/objectActions'
import { NO_SELECTION, selectIds, selectionAfter, type Selection } from '../../src/core/selection'
import { boxOf } from '../../src/core/objectGeometry'
import { imageGeometry } from '../../src/core/images/geometry'
import { shapeGeometry } from '../../src/core/shapes'
import { msg, say, type Msg } from '../../src/i18n'

const SIZE = { width: 600, height: 800 }
const page = (id: string, size = SIZE): DocumentPage => ({ id, name: id, sourceId: 's', sourceIndex: 0, box: { x: 0, y: 0, ...size }, unit: 1, rotation: 0 })
const textbox: Textbox = { id: 'text', pageId: 'p1', x: 80, y: 500, text: 'Name', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }
const label: Textbox = { ...textbox, id: 'label', labelGroup: 'g' }
const image: ImageOverlay = { kind: 'image', id: 'image', pageId: 'p1', x: 300, y: 300, width: 100, height: 50, lockAspectRatio: true, dataUrl: 'data:,', name: 'Bild', pixelWidth: 1, pixelHeight: 1 }
const shape = (id: string, kind: ShapeOverlay['shape']): ShapeOverlay => ({
  kind: 'shape', shape: kind, id, pageId: 'p1', x: 100, y: 200, width: 150, height: 50, rotation: 0, fill: null, strokeColor: '#111111', strokeWidth: 2,
  ...(kind === 'marker' ? { markerPoints: [{ x: 0, y: 0 }, { x: 1, y: 0 }] } : {}),
  ...(kind === 'signature' ? { signature: { kind: 'strokes', strokes: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] } } : {}),
} as ShapeOverlay)
const comment: CommentOverlay = { kind: 'comment', id: 'note', pageId: 'p1', x: 50, y: 700, note: 'Hallo', createdAt: 1 }
const stroke: Stroke = { id: 'line', pageId: 'p1', points: [{ x: 300, y: 600 }, { x: 340, y: 620 }], color: '#000', width: 2 }
const drawn: Redaction = { id: 'drawn', pageId: 'p1', x: 100, y: 100, width: 80, height: 20, fill: 'black', origin: 'drawn' }
const tied: Redaction = { ...drawn, id: 'tied', y: 150, origin: 'text' }
const older: Redaction = { ...drawn, id: 'older', y: 200, origin: undefined }

const ports: PendingPorts = { prepare: () => null, begin: () => ({ sameState: () => true, finish: () => undefined }), async applyWithView() {} }

function setUp(overlays: Overlay[] = [], marks: Redaction[] = [], pages = [page('p1'), page('p2'), page('p3')]) {
  const store = new EditorStore()
  store.restore({ overlays: structuredClone(overlays), pages, pageSources: [], redactions: structuredClone(marks) })
  const pending = new PendingRedactions(store, ports)
  return { store, pending, objects: new PageObjects(store, pending) }
}
const named = (store: EditorStore) => store.undoLabel ? say(store.undoLabel) : null
const name = (key: Msg) => say(key)

describe('what each kind does, per action and layer (T32.2)', () => {
  const STEP = { dx: 10, dy: -5 }
  const table: [string, Overlay[] | Redaction[], 'overlay' | 'redaction', string[], { move: Msg; nudge: Msg; remove: Msg }][] = [
    ['a textbox', [textbox], 'overlay', ['text'], { move: msg('objects.undo.move'), nudge: msg('objects.undo.keyboardMove'), remove: msg('objects.undo.remove') }],
    ['a picture', [image], 'overlay', ['image'], { move: msg('objects.undo.move'), nudge: msg('objects.undo.keyboardMove'), remove: msg('objects.undo.remove') }],
    ['a shape', [shape('rect', 'rect')], 'overlay', ['rect'], { move: msg('objects.undo.move'), nudge: msg('objects.undo.keyboardMove'), remove: msg('objects.undo.remove') }],
    ['a signature', [shape('sig', 'signature')], 'overlay', ['sig'], { move: msg('objects.undo.move'), nudge: msg('objects.undo.keyboardMove'), remove: msg('objects.undo.remove') }],
    ['a Textmarker', [shape('mark', 'marker')], 'overlay', ['mark'], { move: msg('objects.undo.move'), nudge: msg('objects.undo.keyboardMove'), remove: msg('objects.undo.remove') }],
    ['a comment', [comment], 'overlay', ['note'], { move: msg('objects.undo.move'), nudge: msg('objects.undo.keyboardMove'), remove: msg('objects.undo.remove') }],
    ['a drawing', [stroke], 'overlay', ['line'], { move: msg('objects.undo.moveGroup'), nudge: msg('objects.undo.keyboardMoveGroup'), remove: msg('objects.undo.removeGroup') }],
    ['a group of foil', [textbox, image, comment], 'overlay', ['text', 'image', 'note'], { move: msg('objects.undo.moveGroup'), nudge: msg('objects.undo.keyboardMoveGroup'), remove: msg('objects.undo.removeGroup') }],
    ['an area drawn by hand', [drawn], 'redaction', ['drawn'], { move: msg('export.undo.move'), nudge: msg('export.undo.move'), remove: msg('export.undo.remove') }],
    ['an area tied to text', [tied], 'redaction', ['tied'], { move: msg('export.undo.move'), nudge: msg('export.undo.move'), remove: msg('export.undo.remove') }],
    ['a group of areas', [drawn, tied], 'redaction', ['drawn', 'tied'], { move: msg('export.undo.move'), nudge: msg('export.undo.move'), remove: msg('export.undo.remove') }],
  ]
  for (const [what, items, layer, ids, labels] of table) {
    const make = () => layer === 'overlay' ? setUp(items as Overlay[]) : setUp([], items as Redaction[])
    const list = (state: EditorState): readonly { id: string; pageId: string }[] => layer === 'overlay' ? state.overlays : state.redactions ?? []
    it(`${what}: move, nudge and remove are one named step each, on the ${layer === 'overlay' ? 'foil' : 'pending areas'}`, () => {
      const { store, objects } = make()
      expect(objects.layerOf(ids)).toBe(layer)
      const before = structuredClone(store.state)
      expect(objects.move(ids, STEP)).toEqual({ done: true, after: { kind: 'same' } })
      expect(named(store)).toBe(name(labels.move))
      store.undo()
      expect(store.state).toEqual(before)
      expect(objects.nudge(ids, { dx: 1, dy: 0 })).toEqual({ done: true, after: { kind: 'same' } })
      expect(named(store)).toBe(name(labels.nudge))
      const stood = objects.pageIndexOf(ids)
      expect(stood).toBeGreaterThanOrEqual(0)
      expect(objects.remove(ids)).toEqual({ done: true, after: { kind: 'none', pageIndex: stood, removed: ids, ...(what === 'a comment' ? { comment: true } : {}) } })
      expect(named(store)).toBe(name(labels.remove))
      expect(list(store.state).filter(item => ids.includes(item.id))).toEqual([])
      store.undo()
      expect(list(store.state).filter(item => ids.includes(item.id))).toHaveLength(ids.length)
    })
  }
  it('a move that cannot go further (at the page edge) is no step', () => {
    const { store, objects } = setUp([{ ...image, x: 500 }])
    expect(objects.move(['image'], { dx: 50, dy: 0 })).toEqual({ done: false, after: { kind: 'same' } })
    expect(store.canUndo).toBe(false)
  })
  it('quick arrow presses on one object form one step, also when the direction changes', () => {
    const { store, objects } = setUp([textbox])
    objects.nudge(['text'], { dx: 1, dy: 0 })
    objects.nudge(['text'], { dx: 0, dy: 1 })
    store.undo()
    expect(store.state.overlays[0]).toMatchObject({ x: 80, y: 500 })
  })
  it('a corner of a picture, a shape and an area: one step by drag, one merged step by keys', () => {
    const { store, objects } = setUp([image, shape('sig', 'signature')], [])
    expect(objects.resize('image', 'se', { dx: 20, dy: -10 }, 'drag').done).toBe(true)
    expect(named(store)).toBe(name(msg('objects.undo.resize')))
    objects.resize('sig', 'se', { dx: 1, dy: 0 }, 'keys')
    objects.resize('sig', 'se', { dx: 1, dy: 0 }, 'keys')
    expect(named(store)).toBe(name(msg('objects.undo.resize')))
    store.undo()
    expect(store.state.overlays[1]).toMatchObject({ width: 150 })
    const marks = setUp([], [drawn])
    expect(marks.objects.resize('drawn', 'ne', { dx: 10, dy: 10 }, 'drag').done).toBe(true)
    expect(named(marks.store)).toBe(name(msg('export.undo.resize')))
  })
  it('names that do not exist do nothing', () => {
    const { store, objects } = setUp([textbox])
    expect(objects.move(['ghost'], { dx: 1, dy: 1 }).done).toBe(false)
    expect(objects.remove(['ghost']).done).toBe(false)
    expect(objects.carry(['ghost'], 1).done).toBe(false)
    expect(store.canUndo).toBe(false)
  })
})

describe('whether objects may change pages (T32.2, V2)', () => {
  const table: [string, Overlay[], Redaction[], string[], boolean][] = [
    ['a textbox', [textbox], [], ['text'], true],
    ['a picture', [image], [], ['image'], true],
    ['a signature', [shape('sig', 'signature')], [], ['sig'], true],
    ['a comment', [comment], [], ['note'], true],
    ['a drawing', [stroke], [], ['line'], true],
    ['a Textmarker', [shape('mark', 'marker')], [], ['mark'], false],
    ['a page label', [label], [], ['label'], false],
    ['a group of foil', [textbox, image, stroke], [], ['text', 'image', 'line'], true],
    ['a group with a Textmarker', [textbox, shape('mark', 'marker')], [], ['text', 'mark'], false],
    ['a group with a page label', [image, label], [], ['image', 'label'], false],
    ['an area drawn by hand', [], [drawn], ['drawn'], true],
    ['an area of an older draft (no origin)', [], [older], ['older'], true],
    ['an area tied to text', [], [tied], ['tied'], false],
    ['a group of drawn areas', [], [drawn, older], ['drawn', 'older'], true],
    ['a group of areas with one tied to text', [], [drawn, tied], ['drawn', 'tied'], false],
    ['nothing', [], [], [], false],
  ]
  for (const [what, overlays, marks, ids, may] of table) {
    it(`${what}: ${may ? 'may' : 'may not'}`, () => {
      const { store, objects } = setUp(overlays, marks)
      expect(objects.canChangePage(ids)).toBe(may)
      const result = objects.carry(ids, 1)
      expect(result.done).toBe(may)
      if (!may) expect(store.canUndo).toBe(false)
    })
  }
  it('carrying chooses the objects on the target page', () => {
    const { store, objects } = setUp([textbox, image])
    expect(objects.carry(['text', 'image'], 2)).toEqual({ done: true, after: { kind: 'chosen', ids: ['text', 'image'], pageIndex: 2 } })
    expect(store.state.overlays.map(item => item.pageId)).toEqual(['p3', 'p3'])
    expect(named(store)).toBe(name(msg('objects.undo.carry', 3)))
  })
})

describe('where a pending area comes from (V2)', () => {
  it('drawn with the tool Schwärzen: drawn; from text or a search hit: tied to text', () => {
    expect(createRedaction('p1', { x: 10, y: 10 }, { x: 60, y: 40 }, SIZE, 'black')?.origin).toBe('drawn')
    const [fromText] = redactionMarks([], [{ pageId: 'p1', size: SIZE, polygons: [[{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 120 }, { x: 100, y: 120 }]] }], 'black')
    expect(fromText.origin).toBe('text')
  })
  it('the origin stays through moves, undo and redo, and is kept with the draft state', () => {
    const { store, objects } = setUp([], [tied])
    objects.move(['tied'], { dx: 5, dy: 5 })
    expect(store.state.redactions![0]).toMatchObject({ origin: 'text', x: 105 })
    store.undo()
    expect(store.state.redactions![0].origin).toBe('text')
    store.redo()
    expect(store.state.redactions![0].origin).toBe('text')
    expect(JSON.parse(JSON.stringify(store.state)).redactions[0].origin).toBe('text')
  })
})

describe('invariant: carried and undone is as before; carried, the objects stand wholly on the page', () => {
  /** A small, repeatable generator: the same cases on every run. */
  function* cases() {
    let seed = 7
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let n = 0; n < 200; n++) {
      const x = next() * 560, y = next() * 760, w = 5 + next() * 700, h = 5 + next() * 900
      const kind = Math.floor(next() * 5)
      const target = page('t', { width: 200 + next() * 700, height: 200 + next() * 900 })
      const overlay: Overlay = kind === 0 ? { ...image, x, y, width: w, height: h }
        : kind === 1 ? { ...shape('sig', 'signature'), x, y, width: w, height: h, rotation: Math.floor(next() * 4) * 90 }
          : kind === 2 ? { ...comment, x, y }
            : kind === 3 ? { ...stroke, points: [{ x, y }, { x: x + w / 3, y: y + h / 3 }] }
              : { ...textbox, x, y, text: 'x'.repeat(1 + Math.floor(next() * 60)) }
      const mark: Redaction = { ...drawn, x: Math.min(x, 590), y: Math.min(y, 790), width: Math.min(w, 600 - Math.min(x, 590)), height: Math.min(h, 800 - Math.min(y, 790)) }
      yield { overlay, mark, target, at: { x: next() * 1200 - 200, y: next() * 1400 - 200 } }
    }
  }
  const inside = (box: { left: number; right: number; top: number; bottom: number }, size: { width: number; height: number }) =>
    box.left >= -1e-6 && box.bottom >= -1e-6 && box.right <= size.width + 1e-6 && box.top <= size.height + 1e-6
  it('for every generated case, foil and areas', () => {
    for (const { overlay, mark, target, at } of cases()) {
      const { store, objects } = setUp([overlay], [mark], [page('p1'), target])
      const before = structuredClone(store.state)
      const size = { width: target.box.width, height: target.box.height }
      expect(objects.carry([overlay.id], 1, { at }).done).toBe(true)
      const moved = store.state.overlays[0]
      if (overlay.kind !== 'comment' && !('text' in overlay)) expect(inside(boxOf(moved), size), JSON.stringify({ overlay, at, size })).toBe(true)
      expect(objects.carry([mark.id], 1, { at }).done).toBe(true)
      expect(inside(boxOf(store.state.redactions![0]), size)).toBe(true)
      store.undo()
      store.undo()
      expect(store.state).toEqual(before)
    }
  })
  it('twice onto the same page with the same place is like once', () => {
    const { store, objects } = setUp([image])
    objects.carry(['image'], 1)
    const once = structuredClone(store.state)
    expect(objects.carry(['image'], 1).done).toBe(false)
    expect(store.state).toEqual(once)
  })
})

describe('what is chosen after an action (T32.3)', () => {
  const ONE = selectIds(['text']), TWO = selectIds(['text', 'image'])
  const cases: [string, () => { after: AfterAction; ids: readonly string[] }, Selection][] = [
    ['moved: the same', () => { const { objects } = setUp([textbox]); return { after: objects.move(['text'], { dx: 5, dy: 5 }).after, ids: [] } }, ONE],
    ['nudged: the same', () => { const { objects } = setUp([textbox]); return { after: objects.nudge(['text'], { dx: 1, dy: 0 }).after, ids: [] } }, ONE],
    ['resized: the same', () => { const { objects } = setUp([image]); return { after: objects.resize('image', 'se', { dx: 5, dy: -5 }, 'drag').after, ids: [] } }, ONE],
    ['removed: nothing', () => { const { objects } = setUp([textbox]); return { after: objects.remove(['text']).after, ids: [] } }, NO_SELECTION],
    ['a group removed: nothing', () => { const { objects } = setUp([textbox, image]); return { after: objects.remove(['text', 'image']).after, ids: [] } }, NO_SELECTION],
  ]
  for (const [what, act, wanted] of cases) it(what, () => expect(selectionAfter(ONE, act().after)).toEqual(wanted))
  it('an area removed: nothing, when it was chosen; something else chosen stays (T33.1, the foil panel)', () => {
    const { objects } = setUp([textbox], [drawn])
    expect(selectionAfter(selectIds(['drawn']), objects.remove(['drawn']).after)).toEqual(NO_SELECTION)
    const again = setUp([textbox, image])
    expect(selectionAfter(ONE, again.objects.remove(['image'], 'foilPanel').after)).toBe(ONE)
    expect(selectionAfter(TWO, setUp([textbox, image]).objects.remove(['image'], 'foilPanel').after)).toEqual(ONE)
  })

  it('carried: the same ids, now on the target page', () => {
    for (const [items, marks, ids] of [[[textbox], [], ['text']], [[textbox, image, stroke], [], ['text', 'image', 'line']], [[], [drawn], ['drawn']]] as [Overlay[], Redaction[], string[]][]) {
      const { store, objects } = setUp(items, marks)
      const { after } = objects.carry(ids, 2)
      expect(after).toEqual({ kind: 'chosen', ids, pageIndex: 2 })
      expect(selectionAfter(TWO, after)).toEqual(selectIds(ids))
      const all: readonly { id: string; pageId: string }[] = [...store.state.overlays, ...(store.state.redactions ?? [])]
      expect(all.filter(item => ids.includes(item.id)).every(item => item.pageId === 'p3')).toBe(true)
    }
  })

  it('a group duplicated: the copies, as a group on the same page', () => {
    const { store, objects } = setUp([textbox, image])
    const { after } = objects.duplicate(['text', 'image'])
    expect(named(store)).toBe(name(msg('objects.undo.duplicateGroup')))
    if (after.kind !== 'chosen') throw new Error(after.kind)
    expect(after.ids).toHaveLength(2)
    expect(after.ids).not.toContain('text')
    expect(after.pageIndex).toBe(0)
    expect(selectionAfter(TWO, after)).toEqual({ kind: 'many', ids: after.ids, anchor: after.ids[0] })
  })

  it('refused or unknown: the same', () => {
    const { objects } = setUp([shape('mark', 'marker')], [tied])
    expect(selectionAfter(ONE, objects.carry(['mark'], 1).after)).toBe(ONE)
    expect(selectionAfter(ONE, objects.carry(['tied'], 1).after)).toBe(ONE)
    expect(selectionAfter(TWO, objects.remove(['nobody']).after)).toBe(TWO)
    expect(selectionAfter(ONE, objects.duplicate(['tied']).after)).toBe(ONE)
  })
})

describe('a picture’s or shape’s own edit is written only when it changed (T32.4)', () => {
  it('unchanged geometry is no step; a change is one; arrow keys merge into one', () => {
    const { store, objects } = setUp([image, shape('rect', 'rect')])
    const picture = () => imageGeometry(store.state.overlays.find(overlay => overlay.id === 'image') as ImageOverlay)
    const rect = () => shapeGeometry(store.state.overlays.find(overlay => overlay.id === 'rect') as ShapeOverlay)
    expect(objects.reshape('image', picture()).done).toBe(false)
    expect(store.canUndo).toBe(false)
    expect(objects.reshape('image', { ...picture(), rotation: 30 }).done).toBe(true)
    expect(named(store)).toBe(name(msg('objects.undo.reshape')))
    store.undo()
    expect(store.canUndo).toBe(false)
    objects.reshape('rect', { ...rect(), rotation: 15 }, 'rotate')
    objects.reshape('rect', { ...rect(), rotation: 30 }, 'rotate')
    expect(named(store)).toBe(name(msg('objects.undo.keyboardEdit')))
    store.undo()
    expect(store.canUndo).toBe(false)
    expect(objects.reshape('nobody', rect()).done).toBe(false)
  })
})

describe('restyling and removing from the foil panel go through the actions too (T33.1)', () => {
  const STYLE = { strokeColor: '#c72b32', strokeWidth: 4, fill: '#ffe34d' }
  const table: [string, Overlay[], string[], Parameters<PageObjects['restyle']>[1], (state: EditorState) => unknown, unknown][] = [
    ['a shape', [shape('rect', 'rect')], ['rect'], STYLE, state => state.overlays[0], expect.objectContaining(STYLE)],
    ['the lines of one Textmarker', [shape('m1', 'marker'), { ...shape('m2', 'marker'), y: 260 }], ['m1', 'm2'], { strokeColor: '#70d99a' },
      state => state.overlays.map(item => (item as ShapeOverlay).strokeColor), ['#70d99a', '#70d99a']],
    ['a group of textboxes', [textbox, { ...textbox, id: 'text2', y: 400 }], ['text', 'text2'], { fontSize: 18 },
      state => state.overlays.map(item => (item as Textbox).fontSize), [18, 18]],
  ]
  for (const [what, items, ids, change, read, wanted] of table) {
    it(`${what}: one step „Stil ändern“, none when nothing changes`, () => {
      const { store, objects } = setUp(items)
      const before = structuredClone(store.state)
      expect(objects.restyle(ids, change)).toEqual({ done: true, after: { kind: 'same' } })
      expect(read(store.state)).toEqual(wanted)
      expect(named(store)).toBe(name(msg('objects.undo.restyle')))
      expect(objects.restyle(ids, change).done).toBe(false)
      store.undo()
      expect(store.state).toEqual(before)
    })
  }
  const panel: [string, Overlay[], Redaction[], string[], Msg][] = [
    ['a textbox', [textbox], [], ['text'], msg('objects.undo.removeFromFoil')],
    ['a comment', [comment], [], ['note'], msg('objects.undo.removeFromFoil')],
    ['a drawing of two strokes', [stroke, { ...stroke, id: 'line2' }], [], ['line', 'line2'], msg('objects.undo.removeFromFoil')],
    ['a pending area', [], [drawn], ['drawn'], msg('export.undo.remove')],
  ]
  for (const [what, items, marks, ids, label] of panel) {
    it(`${what} from the foil panel: one named step, nothing of it chosen, undo brings it back`, () => {
      const { store, objects } = setUp(items, marks)
      const before = structuredClone(store.state)
      const { after } = objects.remove(ids, 'foilPanel')
      expect(after).toMatchObject({ kind: 'none', pageIndex: 0, removed: ids })
      expect(named(store)).toBe(name(label))
      expect(selectionAfter(selectIds(ids), after)).toEqual(NO_SELECTION)
      store.undo()
      expect(store.state).toEqual(before)
    })
  }
})

describe('views send intents instead of writing themselves (T33.1)', () => {
  const seen = { size: 20, spacing: 2 }
  it('a pin dropped on another keeps off it as seen, as one step „Kommentar verschieben“', () => {
    const other: CommentOverlay = { ...comment, id: 'other', x: 200, y: 400 }
    const { store, objects } = setUp([comment, other])
    expect(objects.movePin('note', { x: 205, y: 395 }, seen).done).toBe(true)
    const moved = store.state.overlays[0] as CommentOverlay
    expect(Math.abs(moved.x - 200) >= 22 || Math.abs(moved.y - 400) >= 22).toBe(true)
    expect(named(store)).toBe(name(msg('objects.undo.movePin')))
    expect(objects.movePin('note', { x: moved.x, y: moved.y }, seen).done).toBe(false)
    expect(objects.movePin('text', { x: 1, y: 1 }, seen).done).toBe(false)
  })
  it('a pin as seen bigger (zoomed out) keeps further off', () => {
    const other: CommentOverlay = { ...comment, id: 'other', x: 200, y: 400 }
    const small = setUp([comment, other]), big = setUp([comment, other])
    small.objects.movePin('note', { x: 230, y: 400 }, seen)
    big.objects.movePin('note', { x: 230, y: 400 }, { size: 40, spacing: 2 })
    expect((small.store.state.overlays[0] as CommentOverlay).x).toBe(230)
    expect((big.store.state.overlays[0] as CommentOverlay).x).toBeGreaterThanOrEqual(242)
  })
  it('a textbox turned by its grip, back to 0 and by keys: „Textfeld drehen“; keys merge; no turn is no step', () => {
    const { store, objects } = setUp([textbox])
    expect(objects.turn('text', 0).done).toBe(false)
    expect(store.state.overlays[0]).not.toHaveProperty('rotation')
    expect(objects.turn('text', 30).done).toBe(true)
    expect(named(store)).toBe(name(msg('objects.undo.turn')))
    expect(objects.turn('text', 0).done).toBe(true)
    objects.turn('text', 15, 'keys')
    objects.turn('text', 30, 'keys')
    store.undo()
    expect((store.state.overlays[0] as Textbox).rotation).toBe(0)
    expect(objects.turn('image', 10).done).toBe(false)
  })
  it('an empty textbox or note takes itself away as its own step; one with text stays', () => {
    const { store, objects } = setUp([{ ...textbox, text: ' ' }, { ...comment, note: '' }, image])
    expect(objects.discardEmpty('text')).toEqual({ done: true, after: { kind: 'none', removed: ['text'] } })
    expect(named(store)).toBe(name(msg('objects.undo.discardText')))
    expect(objects.discardEmpty('note').done).toBe(true)
    expect(named(store)).toBe(name(msg('objects.undo.discardComment')))
    expect(objects.discardEmpty('image').done).toBe(false)
    const typed = setUp([comment])
    expect(typed.objects.discardEmpty('note').done).toBe(false)
    expect(typed.objects.discardEmpty('note', '  ').done).toBe(true)
  })
})

describe('placing needs the page (T35.3)', () => {
  it('an object made for a page that is gone meanwhile is not placed', () => {
    const { store, objects } = setUp()
    const result = objects.place('image', { kind: 'overlay', overlays: [{ ...image, pageId: 'gone' }] })
    expect(result).toEqual({ done: false, after: { kind: 'same' } })
    expect(store.state.overlays).toEqual([])
    expect(store.canUndo).toBe(false)
  })
})
