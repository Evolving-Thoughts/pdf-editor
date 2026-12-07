import { describe, expect, test } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import type { CommentOverlay, ImageOverlay, Overlay, ShapeOverlay, Textbox } from '../../src/core/model'
import type { Redaction } from '../../src/core/redactions'
import {
  alignDeltas, distributeDeltas, duplicateGroup, groupStyle, moveGroup, moveRedactionGroup, removeGroup, removeRedactionGroup,
  restyleGroup, shiftGroup,
} from '../../src/core/groupEdit'

const page = { width: 200, height: 300 }
const text = (id: string, x: number, y: number, extra: Partial<Textbox> = {}): Textbox =>
  ({ id, pageId: 'p', x, y, text: id, font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false, ...extra })
const shape = (id: string, x: number, y: number, extra: Partial<ShapeOverlay> = {}): ShapeOverlay =>
  ({ kind: 'shape', shape: 'rect', id, pageId: 'p', x, y, width: 20, height: 10, rotation: 0, fill: null, strokeColor: '#111111', strokeWidth: 3, ...extra })
const image: ImageOverlay = { kind: 'image', id: 'i', pageId: 'p', x: 150, y: 50, width: 40, height: 20, lockAspectRatio: true, dataUrl: 'data:,', name: 'a', pixelWidth: 1, pixelHeight: 1 }
const pin: CommentOverlay = { kind: 'comment', id: 'c', pageId: 'p', x: 20, y: 200, note: 'n', createdAt: 1 }

function storeWith(overlays: Overlay[], redactions: Redaction[] = []) {
  const store = new EditorStore()
  store.restore({ overlays, redactions })
  return store
}
const at = (store: EditorStore, id: string) => store.state.overlays.find(o => o.id === id) as Overlay & { x: number; y: number }

describe('moving a group', () => {
  test('everything moves by the same distance in one undo step', () => {
    const store = storeWith([text('t', 10, 10), shape('s', 50, 50), pin, text('other', 5, 5)])
    store.dispatch(moveGroup(store.state.overlays, ['t', 's', 'c'], { dx: 10, dy: -5 }, page)!)
    expect([at(store, 't').x, at(store, 't').y, at(store, 's').x, at(store, 's').y, at(store, 'c').x, at(store, 'c').y]).toEqual([20, 5, 60, 45, 30, 195])
    expect(at(store, 'other').x).toBe(5)
    store.undo()
    expect([at(store, 't').x, at(store, 's').x, at(store, 'c').x]).toEqual([10, 50, 20])
    expect(store.canUndo).toBe(false)
  })

  test('the group stops as a whole at the page edge, it does not squeeze together', () => {
    const store = storeWith([shape('s', 50, 50), image])
    store.dispatch(moveGroup(store.state.overlays, ['s', 'i'], { dx: 30, dy: 0 }, page)!)
    expect([at(store, 'i').x, at(store, 's').x]).toEqual([160, 60])
    expect(moveGroup(store.state.overlays, ['s', 'i'], { dx: 5, dy: 0 }, page)).toBeNull()
  })

  test('arrow-key repeats merge into one step; another group does not', () => {
    const store = storeWith([text('t', 10, 10), text('u', 40, 10), text('v', 70, 10)])
    for (let i = 0; i < 3; i++) store.dispatch(moveGroup(store.state.overlays, ['t', 'u'], { dx: 1, dy: 0 }, page, true)!)
    store.dispatch(moveGroup(store.state.overlays, ['u', 'v'], { dx: 1, dy: 0 }, page, true)!)
    store.undo()
    expect([at(store, 't').x, at(store, 'u').x, at(store, 'v').x]).toEqual([13, 43, 70])
    store.undo()
    expect([at(store, 't').x, at(store, 'u').x]).toEqual([10, 40])
    expect(store.canUndo).toBe(false)
  })
})

describe('removing and duplicating', () => {
  test('removing is one step and undo brings each back at its place in the order', () => {
    const store = storeWith([text('a', 1, 1), text('b', 2, 2), text('c', 3, 3), text('d', 4, 4)])
    store.dispatch(removeGroup(store.state.overlays, ['b', 'd']))
    expect(store.state.overlays.map(o => o.id)).toEqual(['a', 'c'])
    store.undo()
    expect(store.state.overlays.map(o => o.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  test('duplicates land a step down and right, with new ids, as one step', () => {
    const store = storeWith([text('a', 10, 100), shape('s', 50, 50)])
    let n = 0
    const { command, ids } = duplicateGroup(store.state.overlays, ['a', 's'], page, () => `copy-${++n}`)
    store.dispatch(command)
    expect(ids).toEqual(['copy-1', 'copy-2'])
    expect([at(store, 'copy-1').x, at(store, 'copy-1').y, at(store, 'copy-2').x, at(store, 'copy-2').y]).toEqual([22, 88, 62, 38])
    store.undo()
    expect(store.state.overlays).toHaveLength(2)
  })
})

describe('aligning and distributing', () => {
  const boxes = [
    { id: 'a', box: { x: 10, y: 10, width: 20, height: 10 } },
    { id: 'b', box: { x: 50, y: 40, width: 40, height: 20 } },
    { id: 'c', box: { x: 100, y: 0, width: 10, height: 30 } },
  ]
  test('to the edges and the middle of the group', () => {
    expect(alignDeltas(boxes, 'left')).toEqual([{ id: 'b', dx: -40, dy: 0 }, { id: 'c', dx: -90, dy: 0 }])
    expect(alignDeltas(boxes, 'right')).toEqual([{ id: 'a', dx: 80, dy: 0 }, { id: 'b', dx: 20, dy: 0 }])
    expect(alignDeltas(boxes, 'center')).toEqual([{ id: 'a', dx: 40, dy: 0 }, { id: 'b', dx: -10, dy: 0 }, { id: 'c', dx: -45, dy: 0 }])
    expect(alignDeltas(boxes, 'top')).toEqual([{ id: 'a', dx: 0, dy: 40 }, { id: 'c', dx: 0, dy: 30 }])
    expect(alignDeltas(boxes, 'bottom')).toEqual([{ id: 'a', dx: 0, dy: -10 }, { id: 'b', dx: 0, dy: -40 }])
  })

  test('evenly spread from three on: equal gaps, the outer two stay', () => {
    expect(distributeDeltas(boxes, 'horizontal')).toEqual([{ id: 'b', dx: -5, dy: 0 }])
    const tall = [
      { id: 'a', box: { x: 0, y: 0, width: 10, height: 10 } },
      { id: 'b', box: { x: 0, y: 15, width: 10, height: 10 } },
      { id: 'c', box: { x: 0, y: 100, width: 10, height: 10 } },
    ]
    expect(distributeDeltas(tall, 'vertical')).toEqual([{ id: 'b', dx: 0, dy: 35 }])
    expect(distributeDeltas(boxes.slice(0, 2), 'horizontal')).toEqual([])
  })

  test('the moves are one undo step; each item stays on the page', () => {
    const store = storeWith([text('t', 10, 10), shape('s', 50, 50)])
    store.dispatch(shiftGroup(store.state.overlays, [{ id: 't', dx: 300, dy: 0 }, { id: 's', dx: 0, dy: 5 }], page)!)
    expect([at(store, 't').x, at(store, 's').y]).toEqual([200, 55])
    store.undo()
    expect([at(store, 't').x, at(store, 's').y]).toEqual([10, 50])
    expect(shiftGroup(store.state.overlays, [], page)).toBeNull()
  })
})

describe('shared formatting', () => {
  test('only what all of them have; different values are "mixed"', () => {
    expect(groupStyle([text('a', 0, 0), text('b', 0, 0, { fontSize: 20 })])).toEqual({ kind: 'text', font: 'helvetica', fontSize: 'mixed' })
    expect(groupStyle([shape('s', 0, 0), shape('r', 0, 0, { strokeColor: '#2455c7' })])).toEqual({ kind: 'shape', strokeColor: 'mixed', strokeWidth: 3 })
    expect(groupStyle([text('a', 0, 0), shape('s', 0, 0)])).toEqual({ kind: 'none' })
    expect(groupStyle([shape('s', 0, 0), shape('g', 0, 0, { shape: 'signature' })])).toEqual({ kind: 'none' })
  })

  test('a change reaches all of them as one step', () => {
    const store = storeWith([text('a', 0, 0), text('b', 0, 0, { fontSize: 20 }), shape('s', 0, 0)])
    store.dispatch(restyleGroup(store.state.overlays, ['a', 'b'], { fontSize: 16 })!)
    expect(store.state.overlays.map(o => (o as Textbox).fontSize)).toEqual([16, 16, undefined])
    store.dispatch(restyleGroup(store.state.overlays, ['s'], { strokeColor: '#c72b32' })!)
    expect((store.state.overlays[2] as ShapeOverlay).strokeColor).toBe('#c72b32')
    store.undo(); store.undo()
    expect(store.state.overlays.map(o => (o as Textbox).fontSize)).toEqual([12, 20, undefined])
    expect(restyleGroup(store.state.overlays, ['a'], { fontSize: 12 })).toBeNull()
  })
})

describe('pending redaction areas', () => {
  const mark = (id: string, x: number): Redaction => ({ id, pageId: 'p', x, y: 10, width: 20, height: 10, fill: 'black' })
  test('move together, stop together at the edge, and go together, each in one step', () => {
    const store = storeWith([], [mark('r1', 10), mark('r2', 150), mark('r3', 60)])
    store.dispatch(moveRedactionGroup(store.state, ['r1', 'r2'], { dx: 50, dy: 0 }, page)!)
    expect(store.state.redactions!.map(m => m.x)).toEqual([40, 180, 60])
    store.dispatch(removeRedactionGroup(store.state, ['r1', 'r3']))
    expect(store.state.redactions!.map(m => m.id)).toEqual(['r2'])
    store.undo(); store.undo()
    expect(store.state.redactions!.map(m => m.x)).toEqual([10, 150, 60])
  })
})
