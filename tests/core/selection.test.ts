import { describe, expect, test } from 'vitest'
import { NO_SELECTION, NOT_PICKING, bandHits, chosenFoilKeys, chosenShapes, drawingIds, holdsPage, isSelected, liveSelection, pickingAfter, pruneSelection, selectableItems, selectAll, selectedIds, selectIds, selectionUnits, selectOne, showsGroup, soleId, toggleItems, withDrawings, type Picking, type Selectable } from '../../src/core/selection'
import { createShape } from '../../src/core/shapes'
import { foilItems } from '../../src/core/foil'
import type { Redaction } from '../../src/core/redactions'
import type { Overlay } from '../../src/core/model'
import { selectionCount, toggleSelected } from './singleCommands'

const items: Selectable[] = [
  { id: 'a', pageId: 'p1', layer: 'overlay' },
  { id: 'b', pageId: 'p1', layer: 'overlay' },
  { id: 'c', pageId: 'p1', layer: 'overlay' },
  { id: 'd', pageId: 'p2', layer: 'overlay' },
  { id: 'r1', pageId: 'p1', layer: 'redaction' },
  { id: 'r2', pageId: 'p1', layer: 'redaction' },
]
const lookup = (id: string) => items.find(item => item.id === id)

describe('selection', () => {
  test('one id or none', () => {
    expect(selectOne(null)).toEqual(NO_SELECTION)
    expect(selectOne('a')).toEqual({ kind: 'one', id: 'a' })
    expect(soleId(selectOne('a'))).toBe('a')
    expect(selectionCount(NO_SELECTION)).toBe(0)
  })

  test('shift-click adds to the group and takes away again; one left is one, not a group of one', () => {
    let selection = toggleSelected(NO_SELECTION, 'a', lookup)
    expect(selection).toEqual({ kind: 'one', id: 'a' })
    selection = toggleSelected(selection, 'b', lookup)
    expect(selection).toEqual({ kind: 'many', ids: ['a', 'b'], anchor: 'a' })
    expect(soleId(selection)).toBeNull()
    selection = toggleSelected(selection, 'c', lookup)
    expect(selectedIds(selection)).toEqual(['a', 'b', 'c'])
    selection = toggleSelected(selection, 'a', lookup)
    expect(selection).toEqual({ kind: 'many', ids: ['b', 'c'], anchor: 'b' })
    selection = toggleSelected(selection, 'c', lookup)
    expect(selection).toEqual({ kind: 'one', id: 'b' })
    expect(toggleSelected(selection, 'b', lookup)).toEqual(NO_SELECTION)
  })

  test('a group stays on one page and in one layer: anything else starts over', () => {
    const group = toggleSelected(selectOne('a'), 'b', lookup)
    expect(toggleSelected(group, 'd', lookup)).toEqual({ kind: 'one', id: 'd' })
    expect(toggleSelected(group, 'r1', lookup)).toEqual({ kind: 'one', id: 'r1' })
    expect(toggleSelected(selectOne('r1'), 'r2', lookup)).toEqual({ kind: 'many', ids: ['r1', 'r2'], anchor: 'r1' })
    expect(toggleSelected(group, 'gone', lookup)).toBe(group)
  })

  test('select all takes the page and layer of the given item', () => {
    expect(selectAll(items, 'p1', 'overlay')).toEqual({ kind: 'many', ids: ['a', 'b', 'c'], anchor: 'a' })
    expect(selectAll(items, 'p2', 'overlay')).toEqual({ kind: 'one', id: 'd' })
    expect(selectAll(items, 'p3', 'overlay')).toEqual(NO_SELECTION)
    expect(selectAll(items, 'p1', 'redaction')).toEqual({ kind: 'many', ids: ['r1', 'r2'], anchor: 'r1' })
  })

  test('ids that no longer exist (deleted, undone) leave the selection', () => {
    const group = { kind: 'many' as const, ids: ['a', 'b', 'c'], anchor: 'a' }
    const live = (gone: string[]) => (id: string) => !gone.includes(id)
    expect(pruneSelection(group, live([]))).toBe(group)
    expect(pruneSelection(group, live(['a']))).toEqual({ kind: 'many', ids: ['b', 'c'], anchor: 'b' })
    expect(pruneSelection(group, live(['a', 'b']))).toEqual({ kind: 'one', id: 'c' })
    expect(pruneSelection(group, live(['a', 'b', 'c']))).toEqual(NO_SELECTION)
    expect(pruneSelection(selectOne('a'), live(['a']))).toEqual(NO_SELECTION)
    expect(isSelected(group, 'b')).toBe(true)
    expect(isSelected(group, 'd')).toBe(false)
  })

  test('a drawn frame catches what it touches, in the order given', () => {
    const boxes = [
      { id: 'a', box: { left: 10, top: 10, right: 30, bottom: 30 } },
      { id: 'b', box: { left: 50, top: 10, right: 70, bottom: 30 } },
      { id: 'c', box: { left: 10, top: 80, right: 30, bottom: 100 } },
    ]
    expect(bandHits(boxes, { left: 0, top: 0, right: 60, bottom: 40 })).toEqual(['a', 'b'])
    expect(bandHits(boxes, { left: 31, top: 0, right: 41, bottom: 100 })).toEqual([])
    expect(bandHits(boxes, { left: 25, top: 25, right: 55, bottom: 85 })).toEqual(['a', 'b', 'c'])
  })

  test('freehand lines can be selected like the rest; pending areas are their own layer', () => {
    const overlays = [
      { id: 't', pageId: 'p', x: 0, y: 0, text: 'a', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false },
      { id: 'line', pageId: 'p', points: [{ x: 0, y: 0 }], color: '#000', width: 1 },
      { kind: 'comment', id: 'c', pageId: 'p', x: 0, y: 0, note: '', createdAt: 0 },
    ] as Overlay[]
    expect(selectableItems(overlays, [{ id: 'r', pageId: 'p', x: 0, y: 0, width: 5, height: 5, fill: 'black' }])).toEqual([
      { id: 't', pageId: 'p', layer: 'overlay' }, { id: 'line', pageId: 'p', layer: 'overlay' }, { id: 'c', pageId: 'p', layer: 'overlay' },
      { id: 'r', pageId: 'p', layer: 'redaction' },
    ])
    expect(selectIds(['a', 'b'])).toEqual({ kind: 'many', ids: ['a', 'b'], anchor: 'a' })
  })
})

// T27.7: a freehand drawing is stored as single strokes; strokes written close together are one drawing (as on the foil).
describe('freehand drawings', () => {
  const line = (id: string, x: number, y: number, pageId = 'p'): Overlay =>
    ({ id, pageId, points: [{ x, y }, { x: x + 10, y }], color: '#111111', width: 2 })
  const box: Overlay = { id: 't', pageId: 'p', x: 0, y: 0, text: 'a', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }
  // s1 and s2 are one drawing (6 pt apart), s3 stands far off, s4 is on another page.
  const overlays = [line('s1', 100, 100), box, line('s2', 100, 106), line('s3', 10, 250), line('s4', 100, 100, 'q')]
  const all = selectableItems(overlays)
  const find = (id: string) => all.find(item => item.id === id)

  test('a stroke stands for its whole drawing; anything else for itself', () => {
    expect(drawingIds(overlays, 's2')).toEqual(['s1', 's2'])
    expect(drawingIds(overlays, 's3')).toEqual(['s3'])
    expect(drawingIds(overlays, 's4')).toEqual(['s4'])
    expect(drawingIds(overlays, 't')).toEqual(['t'])
    expect(drawingIds(overlays, 'gone')).toEqual([])
    expect(withDrawings(overlays, ['t', 's2', 's1', 's3'])).toEqual(['t', 's1', 's2', 's3'])
  })

  test('a drawing is added and taken away as a whole', () => {
    let selection = toggleItems(selectOne('t'), drawingIds(overlays, 's1'), find)
    expect(selectedIds(selection)).toEqual(['t', 's1', 's2'])
    selection = toggleItems(selection, drawingIds(overlays, 's3'), find)
    expect(selectedIds(selection)).toEqual(['t', 's1', 's2', 's3'])
    selection = toggleItems(selection, drawingIds(overlays, 's2'), find)
    expect(selectedIds(selection)).toEqual(['t', 's3'])
    expect(toggleItems(selection, ['s4'], find)).toEqual({ kind: 'one', id: 's4' })
    expect(toggleItems(NO_SELECTION, ['s1', 's2'], find)).toEqual({ kind: 'many', ids: ['s1', 's2'], anchor: 's1' })
  })

  test('the selection counts drawings, not strokes, and knows each drawing\'s outline', () => {
    const units = selectionUnits(overlays, ['t', 's1', 's2', 's3'])
    expect(units.map(unit => unit.ids)).toEqual([['t'], ['s1', 's2'], ['s3']])
    expect(units[0].box).toBeUndefined()
    // Points 100…110 × 100…106, widened by half the line width.
    expect(units[1].box).toEqual({ left: 99, bottom: 99, right: 111, top: 107 })
    expect(units.map(unit => unit.key)).toEqual(['t', 's1', 's3'])
  })

  test('a drawing alone shows the group frame: it has no view of its own to show it is chosen', () => {
    expect(showsGroup(selectOne('s3'), overlays)).toBe(true)
    expect(showsGroup(selectIds(['s1', 's2']), overlays)).toBe(true)
    expect(showsGroup(selectOne('t'), overlays)).toBe(false)
    expect(showsGroup(NO_SELECTION, overlays)).toBe(false)
    expect(showsGroup(selectIds(['t', 's3']), overlays)).toBe(true)
  })
})

// What the editor reads off the selection for the screen (moved out of App.tsx).
describe('the selection on screen', () => {
  const style = { fill: null, strokeColor: '#000', strokeWidth: 2 }
  const shape = (id: string, kind: 'rectangle' | 'marker', pageId = 'p') => createShape(kind, [{ x: 0, y: 0 }, { x: 10, y: 10 }], pageId, style, id)!
  const text: Overlay = { id: 't', pageId: 'p', x: 0, y: 0, text: 'a', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }
  const mark: Redaction = { id: 'r', pageId: 'q', x: 0, y: 0, width: 5, height: 5, fill: 'black' }
  const overlays = [shape('a', 'rectangle'), shape('b', 'rectangle'), shape('m', 'marker'), text]

  test('ids that are gone leave it; the same object back when none went', () => {
    const chosen = selectIds(['a', 'gone', 'r'])
    expect(liveSelection(chosen, overlays, [mark])).toEqual(selectIds(['a', 'r']))
    const whole = selectIds(['a', 'b'])
    expect(liveSelection(whole, overlays, [])).toBe(whole)
  })

  test('a page holds the selection when an object or a pending area chosen stands on it', () => {
    expect(holdsPage(selectOne('a'), overlays, [mark], 'p')).toBe(true)
    expect(holdsPage(selectOne('r'), overlays, [mark], 'q')).toBe(true)
    expect(holdsPage(selectOne('r'), overlays, [mark], 'p')).toBe(false)
    expect(holdsPage(NO_SELECTION, overlays, [mark], 'p')).toBe(false)
  })

  test('the shape bar takes one shape or shapes of one kind, nothing mixed', () => {
    expect(chosenShapes(selectIds(['a', 'b']), overlays).map(s => s.id)).toEqual(['a', 'b'])
    expect(chosenShapes(selectIds(['a', 'm']), overlays)).toEqual([])
    expect(chosenShapes(selectIds(['a', 't']), overlays)).toEqual([])
    expect(chosenShapes(NO_SELECTION, overlays)).toEqual([])
  })

  test('„Auswählen“ ends on a removal from its page, on setting something and on a choice on another page', () => {
    const on: Picking = { kind: 'on', pageId: 'p' }, pages = [{ id: 'p' }, { id: 'q' }]
    expect(pickingAfter(on, { kind: 'same' }, pages)).toBe(on)
    expect(pickingAfter(on, { kind: 'chosen', ids: ['a'], pageIndex: 0 }, pages)).toBe(on)
    expect(pickingAfter(on, { kind: 'chosen', ids: ['x'], pageIndex: 1 }, pages)).toBe(NOT_PICKING)
    expect(pickingAfter(on, { kind: 'chosen', ids: ['a'], pageIndex: 0, placed: 'text' }, pages)).toBe(NOT_PICKING)
    expect(pickingAfter(on, { kind: 'none', pageIndex: 0, removed: ['a'] }, pages)).toBe(NOT_PICKING)
    expect(pickingAfter(on, { kind: 'none' }, pages)).toBe(NOT_PICKING)
    // An empty textbox that takes itself away names no page.
    expect(pickingAfter(on, { kind: 'none', removed: ['t'] }, pages)).toBe(on)
    expect(pickingAfter(NOT_PICKING, { kind: 'none' }, pages)).toBe(NOT_PICKING)
  })

  test('the foil entries of the chosen edits, a group by any of its members', () => {
    const items = foilItems({ pages: [{ id: 'p' } as never, { id: 'q' } as never], overlays, redactions: [mark] })
    expect(chosenFoilKeys(items, selectIds(['a', 'r']))).toEqual(new Set(['a', 'r']))
    expect(chosenFoilKeys(items, NO_SELECTION)).toEqual(new Set())
  })
})
