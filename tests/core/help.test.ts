import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { HELP_TOPICS, helpSections, parseHelpSection, searchHelp, type HelpSection } from '../../src/core/help'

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

describe('the help files in the repository', () => {
  const dir = new URL('../../src/help/', import.meta.url)
  const files = Object.fromEntries(readdirSync(fileURLToPath(dir)).filter(name => name.endsWith('.md')).map(name => [name, readFileSync(new URL(name, dir), 'utf8')]))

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
    for (const word of ['Text', 'Bilder', 'unsichtbar', 'Gegenprüfung', 'zum Bild', 'nichts angewendet', 'Entwürfe', 'Originaldatei', 'Lage und Größe'])
      expect(text, word).toContain(word)
  })
})
