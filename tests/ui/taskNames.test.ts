import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { helpSections, wordedSections, wordHelp, type HelpWording } from '../../src/core/help'
import { helpWording } from '../../src/ui/helpContent'
import { MORE_ACTIONS, MORE_ITEMS, phoneTabName, TASKS, taskName, visibleHint, visibleName } from '../../src/ui/tools'
import { sourceWording } from '../../src/ui/sourceWording'

describe('one name per task and device (T27.4)', () => {
  test('phones show the tab’s short word, wider screens the full name', () => {
    expect(taskName('sign', true)).toBe('Signieren')
    expect(taskName('sign', false)).toBe('Unterschreiben')
    expect(taskName('comment', true)).toBe('Notiz')
    expect(taskName('comment', false)).toBe('Kommentieren')
  })

  test('a task without a short word has one name everywhere', () => {
    for (const item of [...TASKS, ...MORE_ITEMS, ...MORE_ACTIONS].filter(entry => !entry.short)) {
      expect(visibleName(item, true), item.id).toBe(item.label)
      expect(visibleName(item, false), item.id).toBe(item.label)
    }
  })

  test('the tab keeps the full name for voice control and adds the word that is seen', () => {
    const sign = TASKS.find(item => item.id === 'sign')!
    expect(phoneTabName(sign)).toBe(`Unterschreiben (${visibleName(sign, true)})`)
  })
})

describe('the help files, worded for each device', () => {
  const dir = new URL('../../src/help/de/', import.meta.url)
  const files = Object.fromEntries(readdirSync(fileURLToPath(dir)).filter(name => name.endsWith('.md')).map(name => [name, readFileSync(new URL(name, dir), 'utf8')]))
  const raw = helpSections(files)
  const desktop = helpWording(false, true), phone = helpWording(true, false), phoneWithKeys = helpWording(true, true)
  const text = (wording: HelpWording) => wordedSections(raw, wording).map(item => [item.title, item.body, ...item.points].join('\n')).join('\n')
  /** Full names that phones never show: the tasks whose tab carries a short word. */
  const hiddenOnPhones = TASKS.filter(item => item.short).map(item => item.label)

  test('every placeholder resolves on every device', () => {
    for (const wording of [desktop, phone, phoneWithKeys, helpWording(false, false)]) expect(() => wordedSections(raw, wording)).not.toThrow()
  })

  test('on a phone the help names tasks as the tabs do, says „tippe“ and names no keys', () => {
    const words = text(phone)
    for (const name of hiddenOnPhones) expect(words).not.toMatch(new RegExp(`\\b${name}\\b`))
    expect(words).toContain('„Signieren“')
    expect(words).toContain('„Notiz“')
    expect(words).not.toMatch(/\b[Kk]lick/)
    expect(words).not.toMatch(/\b(Enter|F1|Esc|Strg|Taste|Tasten|Einzeltasten)\b/)
    expect(wordedSections(raw, phone).map(item => item.id)).not.toContain('tastenkuerzel')
  })

  test('a phone with a keyboard keeps the keys, in the phone’s words', () => {
    expect(text(phoneWithKeys)).toMatch(/\bEnter\b/)
    expect(wordedSections(raw, phoneWithKeys).map(item => item.id)).toContain('tastenkuerzel')
    for (const name of hiddenOnPhones) expect(text(phoneWithKeys)).not.toMatch(new RegExp(`\\b${name}\\b`))
  })

  test('wide screens keep the full names, the clicks and the keys', () => {
    const sections = wordedSections(raw, desktop)
    expect(sections.map(item => item.title)).toEqual(['Ausfüllen', 'Unterschreiben', 'Kommentieren', 'Text ändern', 'Sicher schwärzen', 'Exportieren', 'Zuletzt bearbeitet & Datenschutz', 'Tastenkürzel'])
    const words = text(desktop)
    expect(words).toContain('Wähle „Unterschreiben“')
    expect(words).toContain('Wähle „Kommentieren“ und klicke')
    expect(words).toMatch(/Esc verlässt den Absatz/)
    expect(words).not.toMatch(/[{}]/)
  })
})

describe('tooltips in the device’s words (T27.4b)', () => {
  const items = [...TASKS, ...MORE_ITEMS, ...MORE_ACTIONS]
  const desktop = helpWording(false, true), phone = helpWording(true, false)

  test('on a phone a tooltip says „Tipp“ and names no gesture the phone does not have', () => {
    for (const item of items) {
      const hint = visibleHint(item, phone)
      expect(hint, item.id).not.toMatch(/[Kk]lick|Drag/)
      expect(hint, item.id).not.toMatch(/[{}]/)
    }
    expect(visibleHint(TASKS.find(item => item.id === 'comment')!, phone)).toBe('Tipp auf die Seite setzt eine Notiz')
    expect(visibleHint(MORE_ITEMS.find(item => item.id === 'stamp')!, phone)).toBe('Stempel auswählen und per Tipp setzen')
  })

  test('wide screens keep the click', () => {
    expect(visibleHint(TASKS.find(item => item.id === 'comment')!, desktop)).toBe('Klick auf die Seite setzt eine Notiz')
    expect(visibleHint(MORE_ITEMS.find(item => item.id === 'image')!, desktop)).toBe('PNG- oder JPG-Bild einfügen · auch per Drag & Drop')
    for (const item of items) expect(visibleHint(item, desktop), item.id).not.toMatch(/[{}]/)
  })

  test('„Mehr dazu“ in „Text ändern“ names the undo button where there are no keys', () => {
    expect(wordHelp(sourceWording().keysLine, phone)).not.toMatch(/\b(Strg|Esc|Enter|Tab|Pos1)\b/)
    expect(wordHelp(sourceWording().keysLine, phone)).toContain('„Rückgängig“')
    expect(wordHelp(sourceWording().keysLine, desktop)).toContain('Strg+Z nimmt Eingaben zurück.')
  })
})
