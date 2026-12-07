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

/** How the help speaks on one device (T27.4): tasks by the names that device shows, its gestures, keys only where there are some. */
export interface HelpWording {
  /** Phone layout: the tabs' short words, „tippe“ for „klicke“. */
  phone: boolean
  /** A keyboard is at hand, so keys such as Enter and F1 are worth naming. */
  keys: boolean
  /** The name a task carries on this device; null for an id that is no task. */
  name: (task: string) => string | null
}

/** Resolves the placeholders of a help text, innermost first:
 *  `{tool:sign}` the task's name on the device; `{klicke|tippe}` wide screens | phones; `{keys:…}` or `{keys:…|…}` with | without a keyboard. */
export function wordHelp(text: string, wording: HelpWording, file = 'Hilfe'): string {
  const fail = (why: string): never => { throw new Error(`Hilfe-Datei ${file}: ${why}`) }
  const resolve = (inside: string): string => {
    const tool = /^tool:(.+)$/.exec(inside)
    if (tool) return wording.name(tool[1].trim()) ?? fail(`Unbekannte Aufgabe „${tool[1]}“.`)
    const keys = /^keys:([^|]*)(?:\|(.*))?$/.exec(inside)
    if (keys) return wording.keys ? keys[1] : keys[2] ?? ''
    const choice = /^([^|]*)\|(.*)$/.exec(inside)
    if (choice) return wording.phone ? choice[2] : choice[1]
    return fail(`Unbekannter Platzhalter „{${inside}}“.`)
  }
  let worded = text
  for (let before = ''; before !== worded;) {
    before = worded
    worded = worded.replace(/\{([^{}]*)\}/, (_, inside: string) => resolve(inside))
  }
  if (/[{}]/.test(worded)) fail(`Klammer ohne Gegenstück in „${text}“.`)
  return worded.replace(/\s{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').trim()
}

/** The sections as one device reads them. A point with nothing to say there goes, and so does a section (the keys without a
 *  keyboard). What the other devices would say is searched with the section, so either name finds it. */
export function wordedSections(sections: HelpSection[], wording: HelpWording, others: HelpWording[] = []): HelpSection[] {
  return sections.flatMap(section => {
    const word = (text: string) => wordHelp(text, wording, section.id)
    const body = word(section.body)
    if (!body) return []
    const elsewhere = others.flatMap(other => [section.title, section.body, ...section.points].map(text => wordHelp(text, other, section.id)))
    return [{ ...section, title: word(section.title), body, points: section.points.map(word).filter(Boolean), keywords: [...section.keywords.map(word), ...elsewhere] }]
  })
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
