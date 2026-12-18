// „Sensible Daten finden“ (T39.5): looks through the page text, without AI, for numbers with a check digit, fixed formats,
// values next to labels and the names the person gives. Each hit carries the polygons of its text, as a search hit does,
// so it becomes a pending area tied to text the same way. Framework-free (ADR-004).
import { fragmentRange, gapBefore, type SearchFragment, type SearchPoint } from '../search'
import { validCard, validIban, validIdNumber, validSocialSecurity, validTaxId } from './checkDigits'

/** The kinds, in the order the list shows them and in which they win when two overlap. */
export const SENSITIVE_KINDS = ['name', 'iban', 'card', 'taxId', 'socialSecurity', 'idNumber', 'email', 'phone', 'bic', 'date', 'street', 'postcode', 'labeled'] as const
export type SensitiveKind = typeof SENSITIVE_KINDS[number]

export interface SensitiveHit {
  kind: SensitiveKind
  pageIndex: number
  /** The text as found, for the list. */
  text: string
  /** Displayed page points, top-left origin, like `SearchHit.polygons`. */
  polygons: SearchPoint[][]
}

/** One page's visible text, as the search indexes it. */
export interface SensitivePage { pageIndex: number; fragments: readonly SearchFragment[] }

export interface SensitiveResult {
  hits: SensitiveHit[]
  /** Pages without any text (mostly scans): nothing on them could be looked at. */
  blankPages: number[]
}

/** Where each character of the page string comes from; null for a space or line break the string adds between fragments. */
type Origin = { fragment: number; index: number } | null

interface PageString { text: string; origins: Origin[] }

/** The page as one string: fragments in order, a line break after a line, a space where a visible gap divides two words. */
function pageString(fragments: readonly SearchFragment[]): PageString {
  let text = ''
  const origins: Origin[] = []
  fragments.forEach((fragment, index) => {
    const previous = fragments[index - 1]
    if (previous && !previous.breakAfter && previous.text.length && fragment.text.length && gapBefore(previous, fragment)) { text += ' '; origins.push(null) }
    for (let i = 0; i < fragment.text.length; i++) {
      const char = fragment.text[i]
      text += char === '\0' ? ' ' : char
      origins.push({ fragment: index, index: i })
    }
    if (fragment.breakAfter) { text += '\n'; origins.push(null) }
  })
  return { text, origins }
}

/** The polygons of `[start, end)`: one per run of characters from one fragment. */
function polygonsOf(page: PageString, fragments: readonly SearchFragment[], start: number, end: number): SearchPoint[][] {
  const polygons: SearchPoint[][] = []
  let run: { fragment: number; from: number; to: number } | null = null
  const close = () => { if (run) polygons.push(fragmentRange(fragments[run.fragment], run.from, run.to)); run = null }
  for (let i = start; i < end; i++) {
    const origin = page.origins[i]
    if (!origin || /\s/u.test(page.text[i])) { close(); continue }
    if (run && run.fragment === origin.fragment && run.to === origin.index) run.to = origin.index + 1
    else { close(); run = { fragment: origin.fragment, from: origin.index, to: origin.index + 1 } }
  }
  close()
  return polygons
}

interface Span { kind: SensitiveKind; start: number; end: number }

const NOT_BEFORE = '(?<![\\p{L}\\p{N}])', NOT_AFTER = '(?![\\p{L}\\p{N}])'
const word = (source: string, flags = 'gu') => new RegExp(NOT_BEFORE + source + NOT_AFTER, flags)
const compact = (text: string) => text.replace(/[\s./-]/gu, '')

/** The longest start of a candidate, ending on one of its characters, that `valid` accepts: an IBAN followed by „BIC …“ on
 *  the same line still counts without the words after it. */
function longestValid(text: string, start: number, end: number, valid: (compacted: string) => boolean): number | null {
  for (let stop = end; stop > start; stop--) {
    if (/\s/u.test(text[stop - 1]) || /[\p{L}\p{N}]/u.test(text[stop] ?? '')) continue
    if (valid(compact(text.slice(start, stop)))) return stop
  }
  return null
}

const MONTHS_DE = 'Januar|Jänner|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Jan\\.|Feb\\.|Mär\\.|Apr\\.|Jun\\.|Jul\\.|Aug\\.|Sep\\.|Sept\\.|Okt\\.|Nov\\.|Dez\\.'
const MONTHS_EN = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.?|Apr\\.?|Jun\\.?|Jul\\.?|Aug\\.?|Sep\\.?|Sept\\.?|Oct\\.?|Nov\\.?|Dec\\.?'
const STREET_END = '(?:[sS]tra(?:ße|sse)|[sS]tr\\.|[wW]eg|[aA]llee|[pP]latz|[gG]asse|[rR]ing|[dD]amm|[uU]fer|[cC]haussee|[sS]teig|[pP]fad|[gG]raben|[mM]arkt)'
const LABELS = [
  'Name', 'Vorname', 'Nachname', 'Familienname', 'Geburtsname', 'Geburtsdatum', 'Geburtsort', 'Anschrift', 'Adresse', 'Wohnort', 'Wohnanschrift',
  'Kundennummer', 'Kunden-Nr\\.', 'Kundennr\\.', 'Kd\\.-Nr\\.', 'Mitgliedsnummer', 'Versichertennummer', 'Vertragsnummer', 'Personalnummer',
  'Full name', 'First name', 'Last name', 'Surname', 'Date of birth', 'Birth date', 'Place of birth', 'Address', 'Customer number', 'Customer no\\.', 'Account number',
]
const LABEL = `(?:${LABELS.join('|')})`
/** Country codes a BIC may carry (ISO 3166, the ones in SEPA and a few more); an upper-case word of eight letters is rarely one. */
const BIC_COUNTRIES = new Set('AD AT BE BG CH CY CZ DE DK EE ES FI FR GB GI GR HR HU IE IS IT LI LT LU LV MC MT NL NO PL PT RO SE SI SK SM VA US CA AU JP CN TR'.split(' '))
/** Capitalised words after five digits that are not a place. */
const NOT_A_PLACE = new Set(['Euro', 'EUR', 'Stück', 'Seiten', 'Mitglieder', 'Einwohner', 'Personen', 'Punkte'])

const validDate = (day: number, month: number) => day >= 1 && day <= 31 && month >= 1 && month <= 12

/** Every candidate of every kind on one page string; overlaps are resolved afterwards. */
function candidates(text: string, names: readonly string[]): Span[] {
  const spans: Span[] = []
  const add = (kind: SensitiveKind, start: number, end: number) => { if (end > start) spans.push({ kind, start, end }) }
  const each = (pattern: RegExp, found: (match: RegExpExecArray) => void) => { for (const match of text.matchAll(pattern)) found(match) }

  for (const name of names) {
    const parts = name.trim().split(/\s+/u).filter(Boolean)
    if (!parts.length) continue
    const escaped = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // Not inside an e-mail address or a web address: that is found as what it is.
    const bounded = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}@.])${source}(?![\\p{L}\\p{N}@]|\\.[\\p{L}\\p{N}])`, 'giu')
    each(bounded(parts.map(escaped).join('\\s+')), match => add('name', match.index, match.index + match[0].length))
    // „Herr Mustermann“: each part of a longer name alone, too.
    if (parts.length > 1) for (const part of parts) if ([...part].length > 1) each(bounded(escaped(part)), match => add('name', match.index, match.index + match[0].length))
  }
  each(word('[A-Z]{2}\\d{2}(?:[ ]?[A-Z0-9]){11,32}'), match => {
    const stop = longestValid(text, match.index, match.index + match[0].length, validIban)
    if (stop) add('iban', match.index, stop)
  })
  each(word('\\d(?:[ -]?\\d){12,18}'), match => {
    if (validCard(compact(match[0]))) add('card', match.index, match.index + match[0].length)
  })
  each(word('\\d{2}[ ]?\\d{3}[ ]?\\d{3}[ ]?\\d{3}'), match => { if (validTaxId(compact(match[0]))) add('taxId', match.index, match.index + match[0].length) })
  each(word('\\d{2}[ ]?\\d{6}[ ]?[A-Z][ ]?\\d{3}'), match => { if (validSocialSecurity(compact(match[0]))) add('socialSecurity', match.index, match.index + match[0].length) })
  each(word('[CFGHJKLMNPRTVWXYZ][CFGHJKLMNPRTVWXYZ0-9]{8}[ ]?\\d'), match => { if (validIdNumber(compact(match[0]))) add('idNumber', match.index, match.index + match[0].length) })
  each(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu, match => add('email', match.index, match.index + match[0].length))
  each(new RegExp(`${NOT_BEFORE}(?<!\\p{N}[ /-])(?:\\+\\d{1,3}[ ]?(?:\\(0\\)[ ]?)?|\\(0\\d{1,5}\\)[ ]?|0)\\d{1,5}(?:[ /-]?\\d{2,}){1,5}(?![\\p{N}])`, 'gu'), match => {
    const digits = match[0].replace(/\D/g, '').length
    if (digits >= 7 && digits <= 15) add('phone', match.index, match.index + match[0].length)
  })
  each(word('[A-Z]{4}([A-Z]{2})[A-Z0-9]{2}(?:[A-Z0-9]{3})?'), match => {
    const named = /(?:BIC|SWIFT)[\s:-]*$/u.test(text.slice(Math.max(0, match.index - 16), match.index))
    if (BIC_COUNTRIES.has(match[1]) && (named || /\d/.test(match[0]))) add('bic', match.index, match.index + match[0].length)
  })
  each(word('(\\d{1,2})\\.[ ]?(\\d{1,2})\\.[ ]?(\\d{4}|\\d{2})'), match => { if (validDate(Number(match[1]), Number(match[2]))) add('date', match.index, match.index + match[0].length) })
  each(word('(\\d{1,2})/(\\d{1,2})/(\\d{4})'), match => { if (validDate(Number(match[1]), Number(match[2])) || validDate(Number(match[2]), Number(match[1]))) add('date', match.index, match.index + match[0].length) })
  each(word('(\\d{4})-(\\d{2})-(\\d{2})'), match => { if (validDate(Number(match[3]), Number(match[2]))) add('date', match.index, match.index + match[0].length) })
  each(new RegExp(`${NOT_BEFORE}\\d{1,2}\\.?[ ](?:${MONTHS_DE}|${MONTHS_EN})[ ]\\d{4}${NOT_AFTER}`, 'gu'), match => add('date', match.index, match.index + match[0].length))
  each(new RegExp(`${NOT_BEFORE}(?:${MONTHS_EN})[ ]\\d{1,2},?[ ]\\d{4}${NOT_AFTER}`, 'gu'), match => add('date', match.index, match.index + match[0].length))
  each(new RegExp(`${NOT_BEFORE}(?:\\p{Lu}[\\p{L}.-]*[ -])*\\p{Lu}?[\\p{L}-]*${STREET_END}[ ]?\\d{1,4}(?:[ ]?[a-zA-Z](?![\\p{L}]))?(?:[ ]?[-/][ ]?\\d{1,4})?${NOT_AFTER}`, 'gu'), match => {
    if (/^\p{Lu}/u.test(match[0])) add('street', match.index, match.index + match[0].length)
  })
  each(new RegExp(`${NOT_BEFORE}\\d{1,5}[ ](?:\\p{Lu}\\p{L}+[ ])+(?:Street|St\\.|Road|Rd\\.|Avenue|Ave\\.|Lane|Ln\\.|Drive|Dr\\.|Boulevard|Blvd\\.)`, 'gu'), match => add('street', match.index, match.index + match[0].length))
  each(new RegExp(`${NOT_BEFORE}\\d{5}[ ]+(\\p{Lu}[\\p{L}-]+)(?:[ ](?:am|an der|im|in der|bei|ob der|vor der)[ ]\\p{Lu}[\\p{L}-]+|[ ]\\([\\p{L} .]+\\)|[ ]/[ ]?\\p{Lu}[\\p{L}.]+)?${NOT_AFTER}`, 'gu'), match => {
    if (!NOT_A_PLACE.has(match[1])) add('postcode', match.index, match.index + match[0].length)
  })
  // Values after a label: „Name: Max Mustermann“ up to the line end, the next label or a wide gap; „geb. 01.02.1980“ / „geb. Müller“.
  each(new RegExp(`${NOT_BEFORE}${LABEL}[ ]*:[ ]*`, 'giu'), match => {
    const valueStart = match.index + match[0].length, lineEnd = text.indexOf('\n', valueStart)
    const line = text.slice(valueStart, lineEnd < 0 ? text.length : lineEnd)
    const next = new RegExp(`(?:[ ]{2,}|[ ]${LABEL}[ ]*:)`, 'iu').exec(line)
    const value = (next ? line.slice(0, next.index) : line).replace(/[\s,;]+$/u, '')
    if ([...value].some(char => /[\p{L}\p{N}]/u.test(char))) add('labeled', valueStart, valueStart + value.length)
  })
  each(new RegExp(`${NOT_BEFORE}geb\\.[ ]*([^\\n,;]{1,40}?)(?=[,;\\n]|[ ]{2}|$)`, 'gu'), match => {
    const valueStart = match.index + match[0].length - match[1].length, value = match[1].replace(/\s+$/u, '')
    if (value) add('labeled', valueStart, valueStart + value.length)
  })
  return spans
}

/** One hit per place: a kind earlier in `SENSITIVE_KINDS` wins over a later one that overlaps it; of one kind the longer. */
function resolve(spans: Span[]): Span[] {
  const rank = (kind: SensitiveKind) => SENSITIVE_KINDS.indexOf(kind)
  const sorted = [...spans].sort((a, b) => rank(a.kind) - rank(b.kind) || (b.end - b.start) - (a.end - a.start) || a.start - b.start)
  const kept: Span[] = []
  for (const span of sorted) if (!kept.some(other => span.start < other.end && other.start < span.end)) kept.push(span)
  return kept.sort((a, b) => a.start - b.start)
}

/** `names`: what the person typed, one name per entry; every occurrence is found, case and line breaks aside. */
export function findSensitive(pages: readonly SensitivePage[], names: readonly string[] = []): SensitiveResult {
  const hits: SensitiveHit[] = [], blankPages: number[] = []
  for (const page of pages) {
    if (!page.fragments.some(fragment => fragment.text.replace(/\0/g, '').trim())) { blankPages.push(page.pageIndex); continue }
    const string = pageString(page.fragments)
    for (const span of resolve(candidates(string.text, names))) {
      const polygons = polygonsOf(string, page.fragments, span.start, span.end)
      if (polygons.length) hits.push({ kind: span.kind, pageIndex: page.pageIndex, text: string.text.slice(span.start, span.end).replace(/\s+/gu, ' '), polygons })
    }
  }
  const rank = (kind: SensitiveKind) => SENSITIVE_KINDS.indexOf(kind)
  return { hits: hits.sort((a, b) => rank(a.kind) - rank(b.kind) || a.pageIndex - b.pageIndex), blankPages }
}

/** Names typed into one field: separated by commas, semicolons or lines; empty entries and repeats go. */
export function parseNames(input: string): string[] {
  const seen = new Set<string>(), names: string[] = []
  for (const entry of input.split(/[,;\n]/u)) {
    const name = entry.trim().replace(/\s+/gu, ' ')
    const key = name.toLocaleLowerCase('de')
    if (!name || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}
