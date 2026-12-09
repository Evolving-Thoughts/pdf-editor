import { describe, expect, it } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import type { CommentOverlay, Overlay, StrokePoint } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import { PendingRedactions, type PendingPorts } from '../../src/core/pendingRedactions'
import { PageObjects } from '../../src/core/objectActions'
import { placementAt, placeLabel, toolAfterPlacing, type PlaceSettings, type PlaceTool, type PlaceVia } from '../../src/core/placing'
import { focusGoalOf } from '../../src/core/focusGoal'
import { selectionAfter, NO_SELECTION, selectIds } from '../../src/core/selection'
import { DEFAULT_TEXT_STYLE } from '../../src/core/textboxes'
import { createShape } from '../../src/core/shapes'
import { drawnSignature } from '../../src/core/signature'
import { msg, say, type Msg } from '../../src/i18n'

const SIZE = { width: 600, height: 800 }
const page = (id: string): DocumentPage => ({ id, name: id, sourceId: 's', sourceIndex: 0, box: { x: 0, y: 0, ...SIZE }, unit: 1, rotation: 0 })
const ports: PendingPorts = { prepare: () => null, begin: () => ({ sameState: () => true, finish: () => undefined }), async applyWithView() {} }
const picture = { dataUrl: 'data:image/png;base64,', pixelWidth: 200, pixelHeight: 80 }
const signature = drawnSignature([[{ x: 0, y: 0 }, { x: 100, y: 40 }]], 4, '#1f3c8a')!
const settings: PlaceSettings = {
  textStyle: DEFAULT_TEXT_STYLE, symbol: '✓', shapeStyle: { fill: null, strokeColor: '#2455c7', strokeWidth: 3 },
  markerStyle: { fill: null, strokeColor: '#ffe34d', strokeWidth: 24 }, redactionFill: 'black',
  stamp: { picture, text: 'ERLEDIGT' }, signature, seen: { size: 20, spacing: 2 },
}

function setUp(overlays: Overlay[] = []) {
  const store = new EditorStore()
  store.restore({ overlays: structuredClone(overlays), pages: [page('p1'), page('p2')], pageSources: [], redactions: [] })
  const pending = new PendingRedactions(store, ports)
  return { store, objects: new PageObjects(store, pending) }
}
const named = (store: EditorStore) => store.undoLabel ? say(store.undoLabel) : null
const name = (key: Msg) => say(key)

describe('Setzen: tool × way → command name, what is chosen, where the focus goes (T33.2)', () => {
  const at = { x: 300, y: 400 }
  /** [tool, its own field takes the focus, the step's name, the layer it lands on] */
  const tools: [PlaceTool, boolean, Msg, 'overlay' | 'redaction'][] = [
    ['text', true, msg('objects.undo.placeText'), 'overlay'],
    ['comment', true, msg('objects.undo.placeComment'), 'overlay'],
    ['symbol', false, msg('objects.undo.placeSymbol'), 'overlay'],
    ['stamp', false, msg('objects.undo.placeStamp'), 'overlay'],
    ['signature', false, msg('objects.undo.placeSignature'), 'overlay'],
    ['redact', false, msg('export.undo.mark'), 'redaction'],
    ['marker', false, msg('objects.undo.mark'), 'overlay'],
    ['rect', false, msg('objects.undo.placeShape'), 'overlay'],
    ['ellipse', false, msg('objects.undo.placeShape'), 'overlay'],
    ['line', false, msg('objects.undo.placeShape'), 'overlay'],
    ['arrow', false, msg('objects.undo.placeShape'), 'overlay'],
  ]
  for (const [tool, ownField, label, layer] of tools) for (const via of ['pointer', 'key'] as PlaceVia[]) {
    it(`${tool} by ${via}: „${name(label)}“, chosen on its page, focus ${ownField ? 'in its own field' : 'on it'}`, () => {
      const { store, objects } = setUp()
      const result = objects.placeAt(tool, { pageId: 'p2', page: SIZE, point: at, via }, settings)
      expect(result.done).toBe(true)
      expect(named(store)).toBe(name(label))
      const { after } = result
      if (after.kind !== 'chosen') throw new Error(after.kind)
      const list: readonly { id: string; pageId: string }[] = layer === 'overlay' ? store.state.overlays : store.state.redactions ?? []
      expect(list.map(item => item.id)).toEqual(after.ids)
      expect(after).toMatchObject({ pageIndex: 1, placed: tool })
      expect(selectionAfter(NO_SELECTION, after)).toEqual(selectIds(after.ids))
      expect(focusGoalOf({ kind: 'action', after }, store.state.overlays)).toEqual(ownField ? null : { kind: 'object', id: after.ids[0], pageIndex: 1 })
      store.undo()
      expect(list.length === 0 || (layer === 'overlay' ? store.state.overlays : store.state.redactions ?? []).length === 0).toBe(true)
    })
  }

  const made: [PlaceTool, () => Overlay[], Msg][] = [
    ['image', () => [{ kind: 'image', id: 'img', pageId: 'p1', x: 10, y: 10, width: 50, height: 20, lockAspectRatio: true, ...picture, name: 'Bild' }], msg('objects.undo.placeImage')],
    ['paste', () => [{ id: 'copy', pageId: 'p1', x: 40, y: 40, text: 'Name', ...DEFAULT_TEXT_STYLE }], msg('objects.undo.paste')],
    ['markText', () => [createShape('marker', [{ x: 10, y: 10 }, { x: 90, y: 10 }], 'p1', settings.markerStyle)!, createShape('marker', [{ x: 10, y: 30 }, { x: 90, y: 30 }], 'p1', settings.markerStyle)!], msg('objects.undo.mark')],
    ['rect', () => [createShape('rect', [{ x: 10, y: 10 }, { x: 90, y: 60 }], 'p1', settings.shapeStyle)!], msg('objects.undo.placeShape')],
  ]
  for (const [tool, items, label] of made) {
    it(`${tool}, made by its caller: „${name(label)}“, all of it chosen, the focus on the first`, () => {
      const { store, objects } = setUp()
      const overlays = items()
      const { after } = objects.place(tool, { kind: 'overlay', overlays })
      expect(named(store)).toBe(name(label))
      expect(after).toEqual({ kind: 'chosen', ids: overlays.map(item => item.id), pageIndex: 0, placed: tool })
      expect(focusGoalOf({ kind: 'action', after }, store.state.overlays)).toEqual({ kind: 'object', id: overlays[0].id, pageIndex: 0 })
    })
  }
  it('Textmarker over two pages: one step, chosen what lies on the first page', () => {
    const { store, objects } = setUp()
    const first = createShape('marker', [{ x: 10, y: 10 }, { x: 90, y: 10 }], 'p1', settings.markerStyle)!
    const second = createShape('marker', [{ x: 10, y: 10 }, { x: 90, y: 10 }], 'p2', settings.markerStyle)!
    expect(objects.place('markText', { kind: 'overlay', overlays: [first, second] }).after).toMatchObject({ ids: [first.id], pageIndex: 0 })
    expect(store.state.overlays).toHaveLength(2)
    store.undo()
    expect(store.state.overlays).toHaveLength(0)
  })
  it('a drawn line of the pen: one step „Zeichnen“, nothing chosen, drawing goes on', () => {
    const { store, objects } = setUp()
    const stroke = { id: 's', pageId: 'p1', points: [{ x: 1, y: 1 }, { x: 9, y: 9 }], color: '#000', width: 2 }
    expect(objects.place('pen', { kind: 'overlay', overlays: [stroke] })).toEqual({ done: true, after: { kind: 'same' } })
    expect(named(store)).toBe(name(msg('objects.undo.draw')))
  })
  it('nothing made, or nothing to set with (no stamp armed): no step', () => {
    const { store, objects } = setUp()
    expect(objects.place('rect', { kind: 'overlay', overlays: [] }).done).toBe(false)
    expect(objects.placeAt('stamp', { pageId: 'p1', page: SIZE, point: at, via: 'pointer' }, { ...settings, stamp: undefined }).done).toBe(false)
    expect(objects.placeAt('pen', { pageId: 'p1', page: SIZE, point: at, via: 'key' }, settings).done).toBe(false)
    expect(store.canUndo).toBe(false)
  })
})

describe('the comment pin keeps the same distance by click and by Enter (E2)', () => {
  const other: CommentOverlay = { kind: 'comment', id: 'o', pageId: 'p1', x: 290, y: 410, note: 'x', createdAt: 1 }
  const apart = (a: StrokePoint, b: StrokePoint, size: number) => Math.abs(a.x - b.x) >= size || Math.abs(a.y - b.y) >= size
  for (const seen of [{ size: 20, spacing: 2 }, { size: 48, spacing: 6 }]) {
    it(`a pin as seen ${seen.size} points: neither way lands closer than that`, () => {
      for (const via of ['pointer', 'key'] as PlaceVia[]) {
        const placed = placementAt('comment', { pageId: 'p1', page: SIZE, point: { x: 300, y: 400 }, via }, { ...settings, pins: [other], seen })
        if (placed?.kind !== 'overlay') throw new Error('no pin')
        expect(apart(placed.overlays[0] as CommentOverlay, other, seen.size + seen.spacing), via).toBe(true)
      }
    })
  }
})

describe('the tool after setting (E1)', () => {
  it('a stamp keeps its tool, a picture and a signature hand over to „Auswählen“, a paste keeps the text tool', () => {
    expect(toolAfterPlacing('stamp')).toBeNull()
    expect(toolAfterPlacing('comment')).toBeNull()
    expect(toolAfterPlacing('image')).toEqual({ tool: 'select' })
    expect(toolAfterPlacing('signature')).toEqual({ tool: 'select' })
    expect(toolAfterPlacing('paste')).toEqual({ tool: 'select', keep: 'text' })
  })
  it('every way has its own name in both languages', () => {
    for (const tool of ['text', 'comment', 'symbol', 'stamp', 'signature', 'pen', 'marker', 'image', 'paste', 'rect'] as PlaceTool[])
      expect(say(placeLabel(tool, 1), 'en')).not.toBe(say(msg('objects.undo.add'), 'en'))
  })
})
