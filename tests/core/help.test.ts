import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { HELP_TOPICS, helpSections, parseHelpSection, searchHelp, wordedSections, wordHelp, type HelpSection, type HelpWording } from '../../src/core/help'

const file = (lines: string[]) => lines.join('\n')
const section = (id: string, title: string, body: string, keywords: string[] = []): HelpSection =>
  ({ id: id as HelpSection['id'], title, keywords, body, points: [], extra: null })

describe('help sections as data (T26.17)', () => {
  test('a file is a head with id, title and keywords, then one paragraph and optional points', () => {
    const parsed = parseHelpSection(file([
      '---',
      'id: schwaerzen',
      'title: Sicher schwärzen',
      'keywords: IBAN, geheim,  Balken ',
      '---',
      '',
      'Erste Zeile des Absatzes',
      'geht hier weiter.',
      '',
      '- Ein Punkt',
      '- Noch ein Punkt',
      '',
    ]), 'schwaerzen.md')
    expect(parsed).toEqual({
      id: 'schwaerzen', title: 'Sicher schwärzen', keywords: ['IBAN', 'geheim', 'Balken'],
      body: 'Erste Zeile des Absatzes geht hier weiter.', points: ['Ein Punkt', 'Noch ein Punkt'], extra: null,
    })
  })

  test('Windows line ends and an extra list read the same', () => {
    const parsed = parseHelpSection('---\r\nid: tastenkuerzel\r\ntitle: Tastenkürzel\r\nextra: shortcuts\r\n---\r\nText.\r\n', 'x.md')
    expect(parsed.extra).toBe('shortcuts')
    expect(parsed.keywords).toEqual([])
    expect(parsed.body).toBe('Text.')
  })

  test('a broken file says which file and what is wrong instead of showing half a section', () => {
    expect(() => parseHelpSection('Nur Text', 'a.md')).toThrow(/a\.md/)
    expect(() => parseHelpSection('---\nid: gibtsnicht\ntitle: X\n---\nText', 'b.md')).toThrow(/b\.md.*gibtsnicht/)
    expect(() => parseHelpSection('---\nid: exportieren\n---\nText', 'c.md')).toThrow(/c\.md.*title/)
    expect(() => parseHelpSection('---\nid: exportieren\ntitle: Export\n---\n', 'd.md')).toThrow(/d\.md/)
    expect(() => parseHelpSection('---\nid: exportieren\ntitle: Export\nfarbe: rot\n---\nText', 'e.md')).toThrow(/e\.md.*farbe/)
    expect(() => parseHelpSection('---\nid: exportieren\ntitle: Export\n---\nEins.\n\nZwei.', 'f.md')).toThrow(/f\.md.*Absatz/)
    expect(() => parseHelpSection('---\nid: exportieren\ntitle: Export\nextra: video\n---\nText', 'g.md')).toThrow(/g\.md.*video/)
  })

  test('the sections come in the order of the topics, each exactly once', () => {
    const raw = (id: string) => `---\nid: ${id}\ntitle: ${id}\n---\nText.`
    const files = Object.fromEntries([...HELP_TOPICS].reverse().map(id => [`${id}.md`, raw(id)]))
    expect(helpSections(files).map(item => item.id)).toEqual([...HELP_TOPICS])
    expect(() => helpSections({ ...files, 'doppelt.md': raw('ausfuellen') })).toThrow(/ausfuellen/)
    const { ['datenschutz.md']: _missing, ...short } = files
    void _missing
    expect(() => helpSections(short)).toThrow(/datenschutz/)
  })
})

describe('search over the guides', () => {
  const sections = [
    section('unterschreiben', 'Unterschreiben', 'Zeichne deine Unterschrift mit der Maus.', ['Signatur']),
    section('schwaerzen', 'Sicher schwärzen', 'Was unter dem Balken steht, ist danach weg.', ['IBAN']),
    section('exportieren', 'Exportieren', 'Beim Export entsteht eine neue PDF.'),
  ]
  const ids = (query: string, extra?: Partial<Record<HelpSection['id'], string>>) => searchHelp(sections, query, extra).map(item => item.id)

  test('an empty query shows everything', () => {
    expect(ids('')).toEqual(['unterschreiben', 'schwaerzen', 'exportieren'])
    expect(ids('   ')).toEqual(['unterschreiben', 'schwaerzen', 'exportieren'])
  })

  test('title, text and keywords count, without minding case or umlauts', () => {
    expect(ids('balken')).toEqual(['schwaerzen'])
    expect(ids('SCHWÄRZEN')).toEqual(['schwaerzen'])
    expect(ids('schwarzen')).toEqual(['schwaerzen'])
    expect(ids('signatur')).toEqual(['unterschreiben'])
    expect(ids('iban')).toEqual(['schwaerzen'])
  })

  test('every word has to be found, in any order; parts of words count', () => {
    expect(ids('pdf neue')).toEqual(['exportieren'])
    expect(ids('pdf maus')).toEqual([])
    expect(ids('unterschr')).toEqual(['unterschreiben'])
  })

  test('extra text, such as the key list, is searched with its section', () => {
    expect(ids('strg', { exportieren: 'Strg S Entwurf speichern' })).toEqual(['exportieren'])
  })

  test('nothing found is an empty list', () => {
    expect(ids('Wetterbericht')).toEqual([])
  })
})

const helpFiles = (language: string) => {
  const dir = new URL(`../../src/help/${language}/`, import.meta.url)
  return Object.fromEntries(readdirSync(fileURLToPath(dir)).filter(name => name.endsWith('.md')).map(name => [name, readFileSync(new URL(name, dir), 'utf8')]))
}

describe('the help files in the repository', () => {
  const files = helpFiles('de')

  test('one file per topic, all readable', () => {
    expect(helpSections(files).map(item => item.id)).toEqual([...HELP_TOPICS])
  })

  test('every guide is short: one paragraph, at most four points, no links out', () => {
    for (const item of helpSections(files)) {
      expect(item.body.length, item.id).toBeGreaterThan(80)
      expect(item.body.length, item.id).toBeLessThan(700)
      expect(item.points.length, item.id).toBeLessThanOrEqual(4)
      expect(`${item.body} ${item.points.join(' ')}`, item.id).not.toMatch(/https?:|www\./)
    }
  })

  test('the redaction guide names what is removed, when a page becomes an image and what stays on the device', () => {
    const redaction = helpSections(files).find(item => item.id === 'schwaerzen')!
    const text = `${redaction.body} ${redaction.points.join(' ')}`
    for (const word of ['Text', 'Bilder', 'unsichtbar', 'Gegenprüfung', 'zum Bild', 'nichts angewendet', 'zuletzt bearbeitete PDFs', 'Originaldatei', 'Lage und Größe'])
      expect(text, word).toContain(word)
  })
})

describe('the English help (T30.2)', () => {
  const german = helpSections(helpFiles('de')), english = helpSections(helpFiles('en'))
  const anyName: HelpWording = { phone: false, keys: true, name: tool => tool }

  test('both languages have the same sections, files and extras', () => {
    expect(Object.keys(helpFiles('en')).sort()).toEqual(Object.keys(helpFiles('de')).sort())
    expect(english.map(item => item.id)).toEqual(german.map(item => item.id))
    expect(english.map(item => item.extra)).toEqual(german.map(item => item.extra))
    expect(english.map(item => item.points.length)).toEqual(german.map(item => item.points.length))
  })

  test('the English guides are as short and resolve on every device, in English words', () => {
    for (const item of english) {
      expect(item.body.length, item.id).toBeGreaterThan(80)
      expect(item.body.length, item.id).toBeLessThan(800)
      expect(item.points.length, item.id).toBeLessThanOrEqual(4)
    }
    for (const wording of [anyName, { ...anyName, phone: true, keys: false }]) {
      const text = wordedSections(english, wording).map(item => [item.title, item.body, ...item.points].join(' ')).join(' ')
      expect(text).not.toMatch(/[{}„]|[äöüß]|\b(klicke|tippe|Strg)\b/)
    }
  })
})

describe('the help speaks the device’s words (T27.4)', () => {
  const names: Record<string, [string, string]> = { sign: ['Unterschreiben', 'Signieren'], text: ['Ausfüllen', 'Ausfüllen'] }
  const wording = (phone: boolean, keys = !phone): HelpWording => ({ phone, keys, name: tool => names[tool]?.[phone ? 1 : 0] ?? null })
  const desktop = wording(false), phone = wording(true), phoneWithKeys = wording(true, true)

  test('{tool:id} is the name the task carries on the device', () => {
    expect(wordHelp('Wähle „{tool:sign}“.', desktop)).toBe('Wähle „Unterschreiben“.')
    expect(wordHelp('Wähle „{tool:sign}“.', phone)).toBe('Wähle „Signieren“.')
    expect(wordHelp('{tool:text}', phone)).toBe('Ausfüllen')
  })

  test('{desktop|phone} picks the words of the device, such as „klicke“ and „tippe“', () => {
    expect(wordHelp('{Klicke|Tippe} auf die Seite.', desktop)).toBe('Klicke auf die Seite.')
    expect(wordHelp('{Klicke|Tippe} auf die Seite.', phone)).toBe('Tippe auf die Seite.')
    expect(wordHelp('Mit {Maus, Finger oder Stift|dem Finger} zeichnen.', phone)).toBe('Mit dem Finger zeichnen.')
  })

  test('{keys:…} names keys only where there is a keyboard, {keys:…|…} says something else without one', () => {
    expect(wordHelp('Tippe. {keys:Enter setzt es.}', desktop)).toBe('Tippe. Enter setzt es.')
    expect(wordHelp('Tippe. {keys:Enter setzt es.}', phone)).toBe('Tippe.')
    expect(wordHelp('Tippe. {keys:Enter setzt es.}', phoneWithKeys)).toBe('Tippe. Enter setzt es.')
    expect(wordHelp('{keys:Esc beendet es.|„Beenden“ beendet es.}', phone)).toBe('„Beenden“ beendet es.')
  })

  test('placeholders nest, and the spaces left by a dropped part close up', () => {
    expect(wordHelp('{keys:Esc beendet „{tool:sign}“.|Oben beendet „{tool:sign}“ es.}', phone)).toBe('Oben beendet „Signieren“ es.')
    expect(wordHelp('Eins {keys:zwei} , drei.', phone)).toBe('Eins, drei.')
  })

  test('an unknown task or placeholder is an error, not a gap in the text', () => {
    expect(() => wordHelp('{tool:gibtsnicht}', desktop, 'a.md')).toThrow(/a\.md.*gibtsnicht/)
    expect(() => wordHelp('{farbe}', desktop, 'b.md')).toThrow(/b\.md.*farbe/)
    expect(() => wordHelp('offen {', desktop, 'c.md')).toThrow(/c\.md/)
  })

  const raw: HelpSection[] = [
    { id: 'unterschreiben', title: '{tool:sign}', keywords: ['Signatur'], body: 'Wähle „{tool:sign}“ und {klicke|tippe} auf die Seite.', points: ['Merken geht.', '{keys:Enter setzt sie.}'], extra: null },
    { id: 'tastenkuerzel', title: 'Tastenkürzel', keywords: [], body: '{keys:Strg+Z nimmt zurück.}', points: [], extra: 'shortcuts' },
  ]

  test('a section is worded for the device: title, text and points; a point with nothing to say goes', () => {
    const [sign] = wordedSections(raw, phone)
    expect(sign).toMatchObject({ title: 'Signieren', body: 'Wähle „Signieren“ und tippe auf die Seite.', points: ['Merken geht.'] })
    expect(wordedSections(raw, desktop)[0]).toMatchObject({ title: 'Unterschreiben', body: 'Wähle „Unterschreiben“ und klicke auf die Seite.', points: ['Merken geht.', 'Enter setzt sie.'] })
  })

  test('a section with nothing to say on the device is left out, such as the keys without a keyboard', () => {
    expect(wordedSections(raw, phone).map(item => item.id)).toEqual(['unterschreiben'])
    expect(wordedSections(raw, phoneWithKeys).map(item => item.id)).toEqual(['unterschreiben', 'tastenkuerzel'])
  })

  test('the search finds a section by the other device’s words too', () => {
    const onPhone = wordedSections(raw, phone, [desktop])
    expect(searchHelp(onPhone, 'Unterschreiben').map(item => item.id)).toEqual(['unterschreiben'])
    expect(searchHelp(onPhone, 'Signieren').map(item => item.id)).toEqual(['unterschreiben'])
    const onDesktop = wordedSections(raw, desktop, [phone])
    expect(searchHelp(onDesktop, 'Signieren').map(item => item.id)).toEqual(['unterschreiben'])
    expect(onDesktop[0].body).not.toContain('Signieren')
  })
})
