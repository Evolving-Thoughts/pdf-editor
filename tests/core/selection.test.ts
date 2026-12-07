import { describe, expect, test } from 'vitest'
import {
  NO_SELECTION, bandHits, isSelected, pruneSelection, selectableItems, selectAll, selectedIds, selectIds, selectOne, selectionCount, soleId, toggleSelected,
  type Selectable,
} from '../../src/core/selection'
import type { Overlay } from '../../src/core/model'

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
      { id: 'a', box: { x: 10, y: 10, width: 20, height: 20 } },
      { id: 'b', box: { x: 50, y: 10, width: 20, height: 20 } },
      { id: 'c', box: { x: 10, y: 80, width: 20, height: 20 } },
    ]
    expect(bandHits(boxes, { x: 0, y: 0, width: 60, height: 40 })).toEqual(['a', 'b'])
    expect(bandHits(boxes, { x: 31, y: 0, width: 10, height: 100 })).toEqual([])
    expect(bandHits(boxes, { x: 25, y: 25, width: 30, height: 60 })).toEqual(['a', 'b', 'c'])
  })

  test('freehand lines cannot be selected; pending areas are their own layer', () => {
    const overlays = [
      { id: 't', pageId: 'p', x: 0, y: 0, text: 'a', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false },
      { id: 'line', pageId: 'p', points: [{ x: 0, y: 0 }], color: '#000', width: 1 },
      { kind: 'comment', id: 'c', pageId: 'p', x: 0, y: 0, note: '', createdAt: 0 },
    ] as Overlay[]
    expect(selectableItems(overlays, [{ id: 'r', pageId: 'p', x: 0, y: 0, width: 5, height: 5, fill: 'black' }])).toEqual([
      { id: 't', pageId: 'p', layer: 'overlay' }, { id: 'c', pageId: 'p', layer: 'overlay' }, { id: 'r', pageId: 'p', layer: 'redaction' },
    ])
    expect(selectIds(['a', 'b'])).toEqual({ kind: 'many', ids: ['a', 'b'], anchor: 'a' })
  })
})
