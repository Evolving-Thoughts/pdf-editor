import { describe, expect, test } from 'vitest'
import {
  holdAfterPagePress, KEY_HOLD_MS, keyWhileHeld, NO_HINT, switchedHint, undoName, undoSwitch, KEYS_FREE,
} from '../../src/ui/toolKeyHint'

describe('the hint after a tool key', () => {
  test('names the chosen tool and remembers the one before', () => {
    expect(switchedHint('select', 'rect')).toEqual({ kind: 'switched', from: 'select', to: 'rect', text: 'Rechteck gewählt' })
    expect(switchedHint('rect', 'comment')).toMatchObject({ text: 'Kommentieren gewählt' })
    expect(switchedHint('select', 'text')).toMatchObject({ text: 'Ausfüllen gewählt' })
  })

  test('the same key again says it went back to selecting', () => {
    expect(switchedHint('pen', 'select')).toEqual({ kind: 'switched', from: 'pen', to: 'select', text: 'Zurück zum Auswählen' })
  })

  test('no switch, no hint', () => {
    expect(switchedHint('rect', 'rect')).toEqual(NO_HINT)
  })

  test('undo brings back the tool before, but only while the chosen one is still active', () => {
    const hint = switchedHint('comment', 'rect')
    expect(undoSwitch(hint, 'rect')).toBe('comment')
    expect(undoSwitch(hint, 'ellipse')).toBeNull()
    expect(undoSwitch(NO_HINT, 'rect')).toBeNull()
    expect(undoSwitch({ kind: 'held' }, 'rect')).toBeNull()
  })

  test('the undo button starts with its visible word and says where it goes', () => {
    expect(undoName('select')).toBe('Rückgängig: zurück zum Auswählen')
    expect(undoName('comment')).toBe('Rückgängig: zurück zu Kommentieren')
    expect(undoName('marker')).toBe('Rückgängig: zurück zu Markieren')
  })
})

describe('letters right after a press on the page', () => {
  test('are held for a moment: a field may be about to take them', () => {
    const hold = holdAfterPagePress(1000)
    expect(keyWhileHeld(hold, 1000 + KEY_HOLD_MS - 1).suppress).toBe(true)
  })

  test('each held letter keeps the hold, so typing a word switches nothing', () => {
    let hold = holdAfterPagePress(0)
    for (let at = 500; at <= 6000; at += 500) {
      const result = keyWhileHeld(hold, at)
      expect(result.suppress).toBe(true)
      hold = result.hold
    }
  })

  test('after a pause the letters work again', () => {
    const result = keyWhileHeld(holdAfterPagePress(0), KEY_HOLD_MS)
    expect(result).toEqual({ suppress: false, hold: KEYS_FREE })
  })

  test('nothing held, nothing suppressed', () => {
    expect(keyWhileHeld(KEYS_FREE, 5)).toEqual({ suppress: false, hold: KEYS_FREE })
  })
})

describe('the hint names the tool as the bar shows it (T27.4)', () => {
  test('a phone says the tab’s word, wider screens the full name', () => {
    expect(switchedHint('select', 'signature', true)).toMatchObject({ text: 'Signieren gewählt' })
    expect(switchedHint('select', 'comment', true)).toMatchObject({ text: 'Notiz gewählt' })
    expect(switchedHint('select', 'comment', false)).toMatchObject({ text: 'Kommentieren gewählt' })
    expect(undoName('comment', true)).toBe('Rückgängig: zurück zu Notiz')
  })
})
