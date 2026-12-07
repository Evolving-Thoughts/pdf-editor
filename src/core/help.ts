// The help (T26.17): one file per section in src/help, read here into sections and searched. Framework-free.

/** The sections in the order they are shown; „Mehr dazu“ links name one of these. */
export const HELP_TOPICS = ['ausfuellen', 'unterschreiben', 'kommentieren', 'text-aendern', 'schwaerzen', 'exportieren', 'datenschutz', 'tastenkuerzel'] as const
export type HelpTopic = typeof HELP_TOPICS[number]

/** Something the section shows after its text that comes from the code, not from the file. */
export type HelpExtra = 'shortcuts'
const EXTRAS: readonly HelpExtra[] = ['shortcuts']

export interface HelpSection {
  id: HelpTopic
  title: string
  /** Words people may search for that the text does not use. */
  keywords: string[]
  /** The one paragraph. */
  body: string
  points: string[]
  extra: HelpExtra | null
}

const isTopic = (value: string): value is HelpTopic => (HELP_TOPICS as readonly string[]).includes(value)
const HEAD_KEYS = ['id', 'title', 'keywords', 'extra']

/** Reads one file: a head between `---` lines (id, title, keywords, extra), then one paragraph and optional `- ` points. */
export function parseHelpSection(raw: string, file: string): HelpSection {
  const fail = (why: string): never => { throw new Error(`Hilfe-Datei ${file}: ${why}`) }
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  if (lines[0]?.trim() !== '---') fail('Sie beginnt nicht mit einem Kopf zwischen „---“-Zeilen.')
  const end = lines.indexOf('---', 1)
  if (end < 0) fail('Der Kopf endet nicht mit „---“.')
  const head = new Map<string, string>()
  for (const line of lines.slice(1, end)) {
    if (!line.trim()) continue
    const match = /^([a-z]+):\s*(.*)$/.exec(line.trim())
    if (!match) fail(`Kopfzeile nicht lesbar: „${line}“`)
    const [, key, value] = match!
    if (!HEAD_KEYS.includes(key)) fail(`Unbekannter Eintrag im Kopf: „${key}“`)
    head.set(key, value.trim())
  }
  const id = head.get('id') ?? fail('Es fehlt „id“.')
  if (!isTopic(id)) fail(`Unbekanntes Thema „${id}“.`)
  const title = head.get('title') || fail('Es fehlt „title“.')
  const extra = head.get('extra') || null
  if (extra !== null && !EXTRAS.includes(extra as HelpExtra)) fail(`Unbekannter Zusatz „${extra}“.`)
  const keywords = (head.get('keywords') ?? '').split(',').map(word => word.trim()).filter(Boolean)

  const paragraphs: string[][] = []
  const points: string[] = []
  let current: string[] | null = null
  for (const line of lines.slice(end + 1)) {
    const text = line.trim()
    if (!text) { current = null; continue }
    if (text.startsWith('- ')) { points.push(text.slice(2).trim()); current = null; continue }
    if (!current) paragraphs.push(current = [])
    current.push(text)
  }
  if (paragraphs.length === 0) fail('Es fehlt der Absatz.')
  if (paragraphs.length > 1) fail('Mehr als ein Absatz: je Abschnitt steht ein Absatz, Weiteres als Punkte.')
  return { id: id as HelpTopic, title, keywords, body: paragraphs[0].join(' '), points, extra: extra as HelpExtra | null }
}

/** Every file read, in the order of the topics; a topic missing or given twice is an error, not a gap in the help. */
export function helpSections(files: Record<string, string>): HelpSection[] {
  const byId = new Map<HelpTopic, HelpSection>()
  for (const [name, raw] of Object.entries(files)) {
    const parsed = parseHelpSection(raw, name)
    if (byId.has(parsed.id)) throw new Error(`Hilfe: Thema „${parsed.id}“ steht in zwei Dateien.`)
    byId.set(parsed.id, parsed)
  }
  return HELP_TOPICS.map(id => byId.get(id) ?? (() => { throw new Error(`Hilfe: Es fehlt die Datei für „${id}“.`) })())
}

/** Lower case, without accents and umlaut dots, ß as ss: „Schwärzen“ is found by „schwarzen“ too. */
const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss')

/** Sections where every word of the query occurs (title, text, points, keywords and their extra text), in their order. */
export function searchHelp(sections: HelpSection[], query: string, extra: Partial<Record<HelpTopic, string>> = {}): HelpSection[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return sections
  return sections.filter(section => {
    const text = fold([section.title, section.body, ...section.points, ...section.keywords, extra[section.id] ?? ''].join(' '))
    return words.every(word => text.includes(word))
  })
}
