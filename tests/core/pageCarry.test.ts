import { describe, expect, it } from 'vitest'
import { CommandStack } from '../../src/core/commands'
import type { CommentOverlay, EditorState, ShapeOverlay, Stroke, Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { Redaction } from '../../src/core/redactions'
import { carriedMarks, carriedOverlays, carryCommand } from '../../src/core/pageCarry'
import { overlayBox } from '../../src/core/objectGeometry'
import { say } from '../../src/i18n'

const page = (id: string): DocumentPage => ({ id, name: id, sourceId: 's', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0 })
const A4 = { width: 600, height: 800 }
const signature = (over: Partial<ShapeOverlay> = {}): ShapeOverlay => ({
  kind: 'shape', shape: 'signature', id: 'sig', pageId: 'p1', x: 100, y: 200, width: 150, height: 50, rotation: 0,
  fill: null, strokeColor: '#111111', strokeWidth: 2, signature: { kind: 'strokes', strokes: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] }, ...over,
})
const marker: ShapeOverlay = { ...signature(), id: 'mark', shape: 'marker', signature: undefined, markerPoints: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }
const stroke: Stroke = { id: 'line', pageId: 'p1', points: [{ x: 300, y: 300 }, { x: 340, y: 320 }], color: '#000', width: 2, clips: [[{ x: 300, y: 300 }, { x: 310, y: 300 }, { x: 310, y: 310 }]] }
const comment: CommentOverlay = { kind: 'comment', id: 'note', pageId: 'p1', x: 50, y: 700, note: 'Hallo', createdAt: 1 }
const textbox: Textbox = { id: 'text', pageId: 'p1', x: 80, y: 500, text: 'Name', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }

describe('carrying objects onto another page', () => {
  it('keeps the size and lands with its top left corner where it is dropped', () => {
    const [moved] = carriedOverlays([signature()], ['sig'], { pageId: 'p2', page: A4, at: { x: 200, y: 600 } })!
    expect(moved).toMatchObject({ pageId: 'p2', x: 200, y: 550, width: 150, height: 50 })
  })

  it('without a drop point keeps the same place on the other page', () => {
    const [moved] = carriedOverlays([signature()], ['sig'], { pageId: 'p2', page: A4 })!
    expect(moved).toMatchObject({ pageId: 'p2', x: 100, y: 200, width: 150, height: 50 })
  })

  it('pushes an object that reaches over the edge fully onto the page', () => {
    const [right] = carriedOverlays([signature()], ['sig'], { pageId: 'p2', page: A4, at: { x: 520, y: 20 } })!
    expect(right).toMatchObject({ x: 450, y: 0, width: 150, height: 50 })
    const [left] = carriedOverlays([signature()], ['sig'], { pageId: 'p2', page: A4, at: { x: -40, y: 900 } })!
    expect(left).toMatchObject({ x: 0, y: 750 })
  })

  it('shrinks an object larger than the target page to fit, keeping its proportions', () => {
    const big = signature({ width: 600, height: 200 })
    const [moved] = carriedOverlays([big], ['sig'], { pageId: 'p2', page: { width: 300, height: 400 }, at: { x: 0, y: 400 } })!
    expect(moved).toMatchObject({ x: 0, y: 300, width: 300, height: 100 })
  })

  it('moves a group as a whole: distances stay, every member changes page', () => {
    const moved = carriedOverlays([signature(), stroke, comment, textbox], ['sig', 'line', 'note', 'text'], { pageId: 'p2', page: A4, at: { x: 60, y: 720 } })!
    expect(moved.map(item => item.pageId)).toEqual(['p2', 'p2', 'p2', 'p2'])
    const shift = { x: 60 - 50, y: 720 - 700 }
    expect(moved.find(item => item.id === 'note')).toMatchObject({ x: 60, y: 720 })
    expect(moved.find(item => item.id === 'sig')).toMatchObject({ x: 100 + shift.x, y: 200 + shift.y })
    const line = moved.find(item => item.id === 'line') as Stroke
    expect(line.points[0]).toEqual({ x: 300 + shift.x, y: 300 + shift.y })
    expect(line.clips![0][1]).toEqual({ x: 310 + shift.x, y: 300 + shift.y })
    expect(moved.find(item => item.id === 'text')).toMatchObject({ x: 80 + shift.x, y: 500 + shift.y, fontSize: 12 })
  })

  it('leaves Textmarker lines with their text and page labels with their page', () => {
    expect(carriedOverlays([marker], ['mark'], { pageId: 'p2', page: A4 })).toBeNull()
    expect(carriedOverlays([{ ...textbox, labelGroup: 'g' }], ['text'], { pageId: 'p2', page: A4 })).toBeNull()
    expect(carriedOverlays([signature(), marker], ['sig', 'mark'], { pageId: 'p2', page: A4 })!.map(item => item.id)).toEqual(['sig'])
  })

  it('uses the box the view measured for a textbox', () => {
    const measured = new Map([['text', { left: 80, right: 380, top: 512, bottom: 497 }]])
    expect(overlayBox(textbox, measured)).toEqual(measured.get('text'))
    const [moved] = carriedOverlays([textbox], ['text'], { pageId: 'p2', page: A4, at: { x: 500, y: 700 } }, measured)!
    expect(moved).toMatchObject({ x: 300, y: 700 - 12 })
  })

  it('is one step on the stack with a name, and undo brings everything back as it was', () => {
    const state: EditorState = { pages: [page('p1'), page('p2'), page('p3')], overlays: [stroke, signature(), comment] }
    const before = JSON.stringify(state.overlays)
    const command = carryCommand(state, ['sig', 'note'], { pageId: 'p3', page: A4, at: { x: 10, y: 790 } })!
    expect(say(command.label as never, 'de')).toBe('Auf Seite 3 verschieben')
    expect(say(command.label as never, 'en')).toBe('Move to page 3')
    const stack = new CommandStack(state)
    stack.execute(command)
    expect(state.overlays.map(item => [item.id, item.pageId])).toEqual([['line', 'p1'], ['sig', 'p3'], ['note', 'p3']])
    stack.undo()
    expect(JSON.stringify(state.overlays)).toBe(before)
    stack.redo()
    expect(state.overlays.find(item => item.id === 'sig')?.pageId).toBe('p3')
  })

  it('does nothing when the objects already stand on that page and no place is given', () => {
    const state: EditorState = { pages: [page('p1')], overlays: [signature()] }
    expect(carryCommand(state, ['sig'], { pageId: 'p1', page: A4 })).toBeNull()
  })

  it('carries pending redaction areas the same way', () => {
    const marks: Redaction[] = [
      { id: 'a', pageId: 'p1', x: 100, y: 100, width: 50, height: 20, fill: 'black' },
      { id: 'b', pageId: 'p1', x: 100, y: 140, width: 80, height: 20, fill: 'white' },
    ]
    const moved = carriedMarks(marks, ['a', 'b'], { pageId: 'p2', page: A4, at: { x: 0, y: 800 } })!
    expect(moved).toEqual([
      { id: 'a', pageId: 'p2', x: 0, y: 740, width: 50, height: 20, fill: 'black' },
      { id: 'b', pageId: 'p2', x: 0, y: 780, width: 80, height: 20, fill: 'white' },
    ])
  })
})
