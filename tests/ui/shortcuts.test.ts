import { afterEach, describe, expect, test } from 'vitest'
import { setLocale } from '../../src/i18n'
import { resolveShortcut, SHORTCUT_GROUPS, type KeyInput, type ShortcutContext } from '../../src/ui/shortcuts'
import { MORE_ITEMS, TASKS } from '../../src/ui/tools'

const press = (key: string, modifiers: Partial<KeyInput> = {}): KeyInput =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...modifiers })
const editing: ShortcutContext = { documentOpen: true, tools: 'available', typing: false, blocked: false, modal: false, textBoxSelected: false, singleKeys: true, placing: false }

describe('single-key tool shortcuts', () => {
  test('the spec keys pick their tools', () => {
    const expected = { t: 'text', u: 'sign', z: 'pen', k: 'comment', e: 'sourceText', s: 'redact', r: 'rect', m: 'marker' }
    for (const [key, command] of Object.entries(expected))
      expect(resolveShortcut(press(key), editing)).toEqual({ type: 'command', command })
  })

  test('keys a German speaker can remember (T26.5)', () => {
    const expected = { h: 'symbol', g: 'stamp', z: 'pen', w: 'eraser', d: 'ocr', x: 'table', b: 'image', o: 'ellipse', l: 'line', p: 'arrow', n: 'field' }
    for (const [key, command] of Object.entries(expected))
      expect(resolveShortcut(press(key), editing)).toEqual({ type: 'command', command })
    for (const key of ['a', 'y', 'f', 'c']) expect(resolveShortcut(press(key), editing)).toBeNull()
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
    expect(resolveShortcut(press('t'), { ...editing, tools: 'absent' })).toBeNull()
  })

  test('a locked tool’s key still means its command, which then says why (T29.4)', () => {
    expect(resolveShortcut(press('t'), { ...editing, tools: 'locked' })).toEqual({ type: 'command', command: 'text' })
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
    expect(resolveShortcut(press('s', { ctrlKey: true }), { ...editing, documentOpen: false, tools: 'absent' })).toBeNull()
    expect(resolveShortcut(press('s', { ctrlKey: true }), { ...editing, tools: 'absent' })).toEqual({ type: 'save' })
    expect(resolveShortcut(press('s', { ctrlKey: true }), { ...editing, blocked: true })).toBeNull()
    expect(resolveShortcut(press('s', { ctrlKey: true, shiftKey: true }), editing)).toBeNull()
    expect(resolveShortcut(press('s', { ctrlKey: true, altKey: true }), editing)).toBeNull()
  })
})

describe('single keys can be turned off (WCAG 2.1.4)', () => {
  const off = { ...editing, singleKeys: false }
  test('letters then switch no tool', () => {
    for (const item of [...TASKS, ...MORE_ITEMS]) expect(resolveShortcut(press(item.key.toLowerCase()), off)).toBeNull()
  })
  test('Strg+S stays on', () => {
    expect(resolveShortcut(press('s', { ctrlKey: true }), off)).toEqual({ type: 'save' })
  })
  test('„?“ opens the help at the keys only while single keys are on (T26.17)', () => {
    expect(resolveShortcut(press('?', { shiftKey: true }), editing)).toEqual({ type: 'help', topic: 'tastenkuerzel' })
    expect(resolveShortcut(press('?'), editing)).toEqual({ type: 'help', topic: 'tastenkuerzel' })
    expect(resolveShortcut(press('?', { shiftKey: true }), off)).toBeNull()
  })
  test('„?“ is text while typing and stays out of dialogs', () => {
    expect(resolveShortcut(press('?', { shiftKey: true }), { ...editing, typing: true })).toBeNull()
    expect(resolveShortcut(press('?', { shiftKey: true }), { ...editing, blocked: true })).toBeNull()
    expect(resolveShortcut(press('?', { ctrlKey: true }), editing)).toBeNull()
  })
  test('„?“ also works without a document', () => {
    expect(resolveShortcut(press('?'), { ...editing, documentOpen: false, tools: 'absent' })).toEqual({ type: 'help', topic: 'tastenkuerzel' })
  })
})

describe('F1 opens the help (T26.17)', () => {
  const help = { type: 'help', topic: null }
  test('with or without single keys and a document', () => {
    expect(resolveShortcut(press('F1'), editing)).toEqual(help)
    expect(resolveShortcut(press('F1'), { ...editing, singleKeys: false })).toEqual(help)
    expect(resolveShortcut(press('F1'), { ...editing, documentOpen: false, tools: 'absent' })).toEqual(help)
  })
  test('also while typing or in an open menu, but not under a modal dialog', () => {
    expect(resolveShortcut(press('F1'), { ...editing, typing: true })).toEqual(help)
    expect(resolveShortcut(press('F1'), { ...editing, blocked: true })).toEqual(help)
    expect(resolveShortcut(press('F1'), { ...editing, blocked: true, modal: true })).toBeNull()
  })
  test('with a modifier it is not the help key', () => {
    expect(resolveShortcut(press('F1', { ctrlKey: true }), editing)).toBeNull()
    expect(resolveShortcut(press('F1', { shiftKey: true }), editing)).toBeNull()
  })
})

describe('Enter places the object of the active tool', () => {
  const placing = { ...editing, placing: true }
  test('only where placing applies', () => {
    expect(resolveShortcut(press('Enter'), placing)).toEqual({ type: 'place' })
    expect(resolveShortcut(press('Enter'), editing)).toBeNull()
  })
  test('is no single-letter key: works with single keys off', () => {
    expect(resolveShortcut(press('Enter'), { ...placing, singleKeys: false })).toEqual({ type: 'place' })
  })
  test('not while typing, in dialogs, with modifiers or without tools', () => {
    expect(resolveShortcut(press('Enter'), { ...placing, typing: true })).toBeNull()
    expect(resolveShortcut(press('Enter'), { ...placing, blocked: true })).toBeNull()
    expect(resolveShortcut(press('Enter'), { ...placing, tools: 'absent' })).toBeNull()
    expect(resolveShortcut(press('Enter'), { ...placing, tools: 'locked' })).toBeNull()
    expect(resolveShortcut(press('Enter', { shiftKey: true }), placing)).toBeNull()
    expect(resolveShortcut(press('Enter', { ctrlKey: true }), placing)).toBeNull()
  })
})

describe('the overview lists the keys from the same source', () => {
  const rows = SHORTCUT_GROUPS.flatMap(group => group.rows)
  test('every tool key once, marked as a single key', () => {
    for (const item of [...TASKS, ...MORE_ITEMS]) {
      const found = rows.filter(row => row.keys.length === 1 && row.keys[0] === item.key)
      expect(found).toHaveLength(1)
      expect(found[0]).toMatchObject({ label: item.label, singleKey: true })
    }
  })
  test('Strg shortcuts, Esc, Enter and the arrows are there and not single keys', () => {
    const joined = rows.map(row => row.keys.join('+'))
    for (const keys of ['Strg+Z', 'Strg+Y', 'Strg+S', 'Strg+F', 'Strg+C', 'Strg+V', 'Esc', 'Enter', 'Pfeiltasten'])
      expect(joined).toContain(keys)
    for (const row of rows.filter(row => row.keys[0] === 'Strg' || row.keys[0] === 'Enter')) expect(row.singleKey).toBeFalsy()
  })
  test('„?“ is listed as a single key', () => {
    expect(rows.find(row => row.keys[0] === '?')).toMatchObject({ singleKey: true })
  })
  test('F1 is listed and always on', () => {
    expect(rows.find(row => row.keys[0] === 'F1')).toMatchObject({ label: 'Hilfe öffnen' })
    expect(rows.find(row => row.keys[0] === 'F1')?.singleKey).toBeFalsy()
  })
})

describe('the overview in English (T30.2)', () => {
  afterEach(() => setLocale('de'))
  test('Ctrl instead of Strg, the tools by their English names, the single keys unchanged', () => {
    setLocale('en')
    const rows = SHORTCUT_GROUPS.flatMap(group => group.rows)
    expect(rows.map(row => row.keys.join('+'))).toContain('Ctrl+Z')
    expect(rows.some(row => row.keys.includes('Strg'))).toBe(false)
    expect(rows.find(row => row.keys[0] === 'F1')).toMatchObject({ label: 'Open help' })
    expect(rows.find(row => row.keys[0] === 'T')).toMatchObject({ label: 'Fill in', singleKey: true })
  })
})
