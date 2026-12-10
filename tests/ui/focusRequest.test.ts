import { describe, expect, test } from 'vitest'
import { nextFocus, type FocusEvent, type FocusRequest } from '../../src/ui/focusWhenShown'

const run = (start: FocusRequest, ...events: FocusEvent[]) => events.reduce(nextFocus, start)
const asked: FocusRequest = { kind: 'afterRender', onlyIfLost: false }
const askedIfLost: FocusRequest = { kind: 'afterRender', onlyIfLost: true }

describe('a focus request after an action (T37)', () => {
  test('focuses after the render that follows the action, or waits for its element', () => {
    expect(run(asked, { kind: 'frame', found: true, lost: false })).toEqual({ kind: 'focused' })
    expect(run(asked, { kind: 'frame', found: false, lost: true })).toEqual({ kind: 'waiting', onlyIfLost: false })
    expect(run(asked, { kind: 'frame', found: false, lost: true }, { kind: 'shown', lost: false })).toEqual({ kind: 'focused' })
  })

  test('a press or key of the person before the frame ends it: a double click right after closing a dialog keeps its field', () => {
    expect(run(asked, { kind: 'person', how: 'press' }, { kind: 'frame', found: true, lost: true })).toEqual({ kind: 'dropped', why: 'press' })
    expect(run(askedIfLost, { kind: 'person', how: 'key' }, { kind: 'frame', found: true, lost: true })).toEqual({ kind: 'dropped', why: 'key' })
  })

  test('also while it waits for its element, and the next request ends it', () => {
    const waiting = run(asked, { kind: 'frame', found: false, lost: true })
    expect(run(waiting, { kind: 'person', how: 'press' }, { kind: 'shown', lost: true })).toEqual({ kind: 'dropped', why: 'press' })
    expect(run(waiting, { kind: 'superseded' })).toEqual({ kind: 'dropped', why: 'superseded' })
  })

  test('„only if lost“ is checked when the focus would move, at the frame and when the element comes', () => {
    expect(run(askedIfLost, { kind: 'frame', found: true, lost: false })).toEqual({ kind: 'dropped', why: 'notLost' })
    expect(run(askedIfLost, { kind: 'frame', found: true, lost: true })).toEqual({ kind: 'focused' })
    const waiting = run(askedIfLost, { kind: 'frame', found: false, lost: true })
    expect(run(waiting, { kind: 'shown', lost: false })).toEqual({ kind: 'dropped', why: 'notLost' })
  })

  test('an ended request stays ended', () => {
    expect(run({ kind: 'focused' }, { kind: 'person', how: 'press' })).toEqual({ kind: 'focused' })
    expect(run({ kind: 'dropped', why: 'key' }, { kind: 'frame', found: true, lost: true })).toEqual({ kind: 'dropped', why: 'key' })
  })
})
