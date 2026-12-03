import { describe, expect, test } from 'vitest'
import { resolveShortcut, type KeyInput, type ShortcutContext } from '../../src/ui/shortcuts'
import { MORE_ITEMS, TASKS } from '../../src/ui/tools'

const press = (key: string, modifiers: Partial<KeyInput> = {}): KeyInput =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...modifiers })
const editing: ShortcutContext = { documentOpen: true, toolsAvailable: true, typing: false, blocked: false, textBoxSelected: false }

describe('single-key tool shortcuts', () => {
  test('the spec keys pick their tools', () => {
    const expected = { t: 'text', u: 'pen', k: 'comment', e: 'sourceText', s: 'redact', r: 'rect', m: 'marker' }
    for (const [key, command] of Object.entries(expected))
      expect(resolveShortcut(press(key), editing)).toEqual({ type: 'command', command })
  })

  test('every bar item has its own key', () => {
    const keys = [...TASKS, ...MORE_ITEMS].map(item => item.key.toLowerCase())
    expect(new Set(keys).size).toBe(keys.length)
    for (const item of [...TASKS, ...MORE_ITEMS])
      expect(resolveShortcut(press(item.key.toLowerCase()), editing)).toEqual({ type: 'command', command: item.id })
  })

  test('caps lock still counts, other keys do nothing', () => {
    expect(resolveShortcut(press('R'), editing)).toEqual({ type: 'command', command: 'rect' })
    expect(resolveShortcut(press('q'), editing)).toBeNull()
    expect(resolveShortcut(press('Escape'), editing)).toBeNull()
    expect(resolveShortcut(press('1'), editing)).toBeNull()
  })

  test('typing, dialogs and menus keep their letters', () => {
    expect(resolveShortcut(press('t'), { ...editing, typing: true })).toBeNull()
    expect(resolveShortcut(press('t'), { ...editing, blocked: true })).toBeNull()
    expect(resolveShortcut(press('t'), { ...editing, toolsAvailable: false })).toBeNull()
  })

  test('a selected text or symbol box keeps letters from switching tools, Strg+S still saves', () => {
    expect(resolveShortcut(press('a'), { ...editing, textBoxSelected: true })).toBeNull()
    expect(resolveShortcut(press('b'), { ...editing, textBoxSelected: true })).toBeNull()
    expect(resolveShortcut(press('s', { ctrlKey: true }), { ...editing, textBoxSelected: true })).toEqual({ type: 'save' })
  })

  test('modifier combinations are not tool keys', () => {
    expect(resolveShortcut(press('t', { shiftKey: true }), editing)).toBeNull()
    expect(resolveShortcut(press('t', { altKey: true }), editing)).toBeNull()
    expect(resolveShortcut(press('c', { ctrlKey: true }), editing)).toBeNull()
    expect(resolveShortcut(press('z', { metaKey: true }), editing)).toBeNull()
  })
})

describe('Strg+S', () => {
  test('saves the draft, also while typing', () => {
    expect(resolveShortcut(press('s', { ctrlKey: true }), editing)).toEqual({ type: 'save' })
    expect(resolveShortcut(press('S', { metaKey: true }), { ...editing, typing: true })).toEqual({ type: 'save' })
  })

  test('leaves the browser alone without a document, in dialogs and with other modifiers', () => {
    expect(resolveShortcut(press('s', { ctrlKey: true }), { ...editing, documentOpen: false, toolsAvailable: false })).toBeNull()
    expect(resolveShortcut(press('s', { ctrlKey: true }), { ...editing, toolsAvailable: false })).toEqual({ type: 'save' })
    expect(resolveShortcut(press('s', { ctrlKey: true }), { ...editing, blocked: true })).toBeNull()
    expect(resolveShortcut(press('s', { ctrlKey: true, shiftKey: true }), editing)).toBeNull()
    expect(resolveShortcut(press('s', { ctrlKey: true, altKey: true }), editing)).toBeNull()
  })
})
