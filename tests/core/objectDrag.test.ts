import { describe, expect, it } from 'vitest'
import { DRAG_START_PX, ObjectDrag, sameScene, type GestureScene, type PointerSample } from '../../src/core/objectDrag'

const scene: GestureScene = { zoom: 2, version: 1, tool: 'select', active: true }
const at = (clientX: number, clientY: number, pointerId = 1): PointerSample => ({ pointerId, clientX, clientY, shiftKey: false })
const pressed = () => { const drag = new ObjectDrag<string>(); drag.press(at(10, 10), scene, 'data'); return drag }

describe('the threshold (V1)', () => {
  it('a press that moves less than 3 px is a click: nothing moves, nothing is committed', () => {
    const drag = pressed()
    expect(drag.move(at(12, 10), scene)).toEqual({ kind: 'none' })
    expect(drag.state.kind).toBe('pressed')
    expect(drag.release(at(12, 10), scene)).toEqual({ kind: 'click', data: 'data' })
    expect(drag.state.kind).toBe('ready')
  })
  it('a click with 2 px of movement, in every direction, never commits', () => {
    for (let angle = 0; angle < 360; angle += 15) {
      const drag = pressed(), x = 10 + 2 * Math.cos(angle * Math.PI / 180), y = 10 + 2 * Math.sin(angle * Math.PI / 180)
      drag.move(at(x, y), scene)
      expect(drag.release(at(x, y), scene).kind).toBe('click')
    }
  })
  it(`from ${DRAG_START_PX} px on the press drags, and the step counts from the press, not from the threshold`, () => {
    const drag = pressed()
    const moved = drag.move(at(13, 10), scene)
    expect(moved).toMatchObject({ kind: 'preview', step: { dx: 1.5, dy: 0 } })
    expect(drag.state.kind).toBe('dragging')
    expect(drag.release(at(30, 0), scene)).toMatchObject({ kind: 'commit', step: { data: 'data', dx: 10, dy: 5 } })
  })
  it('once past the threshold, coming back near the start is still a drag (it lands where it was let go)', () => {
    const drag = pressed()
    drag.move(at(20, 10), scene)
    expect(drag.release(at(11, 10), scene)).toMatchObject({ kind: 'commit', step: { dx: 0.5 } })
  })
})

describe('scrolling along', () => {
  it('the pages scrolling under a resting pointer move the object too, and pass the threshold', () => {
    const drag = pressed()
    expect(drag.move(at(10, 10), scene, 4)).toMatchObject({ kind: 'preview', step: { dx: 0, dy: -2, sample: { clientY: 14 } } })
  })
})

describe('what cancels a drag', () => {
  it.each<[string, Partial<GestureScene>]>([
    ['zoom', { zoom: 1 }], ['document version', { version: 2 }], ['tool', { tool: 'pen' }], ['editability', { active: false }],
  ])('a changed %s, while pressed or dragging', (_, change) => {
    const still = pressed()
    expect(still.move(at(11, 10), { ...scene, ...change })).toEqual({ kind: 'cancel' })
    expect(still.state.kind).toBe('ready')
    const moving = pressed()
    moving.move(at(30, 10), scene)
    expect(moving.release(at(40, 10), { ...scene, ...change })).toEqual({ kind: 'cancel' })
  })
  it('a drag may start on an object that only becomes editable through it', () => {
    expect(sameScene({ ...scene, active: false }, scene)).toBe(true)
  })
  it('only one pointer at a time; a foreign pointer has no effect', () => {
    const drag = pressed()
    expect(drag.press(at(0, 0, 2), scene, 'other')).toBe(false)
    expect(drag.move(at(50, 50, 2), scene)).toEqual({ kind: 'none' })
    expect(drag.release(at(50, 50, 2), scene)).toEqual({ kind: 'none' })
    expect(drag.state.kind).toBe('pressed')
  })
  it('after a cancel a new drag can start', () => {
    const drag = pressed()
    drag.cancel()
    expect(drag.release(at(30, 30), scene)).toEqual({ kind: 'none' })
    expect(drag.press(at(0, 0, 2), scene, 'again')).toBe(true)
  })
})

describe('dropping on another page', () => {
  it('over page n the drag carries; back over its own page it moves again', () => {
    const drag = pressed()
    drag.move(at(40, 40), scene)
    drag.over(3)
    expect(drag.state).toMatchObject({ kind: 'carrying', pageIndex: 3 })
    drag.move(at(50, 60), scene)
    expect(drag.state).toMatchObject({ kind: 'carrying', pageIndex: 3 })
    expect(drag.release(at(50, 60), scene)).toMatchObject({ kind: 'carry', pageIndex: 3, step: { dx: 20, dy: -25 } })
    const back = pressed()
    back.move(at(40, 40), scene)
    back.over(3)
    back.over(null)
    expect(back.release(at(40, 40), scene).kind).toBe('commit')
  })
  it('a press under the threshold never carries', () => {
    const drag = pressed()
    drag.over(2)
    expect(drag.state.kind).toBe('pressed')
    expect(drag.release(at(11, 11), scene).kind).toBe('click')
  })
})
