import { afterEach, describe, expect, test } from 'vitest'
import { setLocale } from '../../src/i18n'
import { heldText, switchedText, undoName } from '../../src/ui/toolKeyHint'

afterEach(() => setLocale('de'))

describe('the hint after a tool key', () => {
  test('names the chosen tool', () => {
    expect(switchedText('rect')).toBe('Rechteck gewählt')
    expect(switchedText('comment')).toBe('Kommentieren gewählt')
    expect(switchedText('text')).toBe('Ausfüllen gewählt')
  })

  test('the same key again says it went back to selecting', () => {
    expect(switchedText('select')).toBe('Zurück zum Auswählen')
  })

  test('the undo button starts with its visible word and says where it goes', () => {
    expect(undoName('select')).toBe('Rückgängig: zurück zum Auswählen')
    expect(undoName('comment')).toBe('Rückgängig: zurück zu Kommentieren')
    expect(undoName('marker')).toBe('Rückgängig: zurück zu Markieren')
  })
})

describe('the hint names the tool as the bar shows it (T27.4)', () => {
  test('a phone says the tab’s word, wider screens the full name', () => {
    expect(switchedText('signature', true)).toBe('Signieren gewählt')
    expect(switchedText('comment', true)).toBe('Notiz gewählt')
    expect(switchedText('comment', false)).toBe('Kommentieren gewählt')
    expect(undoName('comment', true)).toBe('Rückgängig: zurück zu Notiz')
  })
})

describe('in English (T30.2)', () => {
  test('the same hints with the English tool names', () => {
    setLocale('en')
    expect(switchedText('rect')).toBe('Rectangle chosen')
    expect(switchedText('select')).toBe('Back to selecting')
    expect(undoName('comment', true)).toBe('Undo: back to Note')
    expect(undoName('select')).toBe('Undo: back to selecting')
    expect(heldText()).toMatch(/^No field open/)
  })
})
