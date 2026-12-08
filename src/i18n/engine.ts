// The redaction engine (src/core/redaction/*, ADR-005) stays as it is and gives its reasons as German sentences. This says
// them in the chosen language, found by the known German sentence (T30.2). An unknown sentence is shown as it came.
import { engineSentences } from './en/engine'
import { getLocale, type Locale } from './locale'

const SLOT = '{}'
/** A path of where something was found: „Seite 2 › Anmerkung 1 (Widget) › Maske“. */
const STEP = ' › '

interface Pattern { match: RegExp; english: string }

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const compile = (german: string, english: string, whole: boolean): Pattern => ({
  match: new RegExp(`^${german.split(SLOT).map(escape).join('(.+?)')}${whole ? '$' : ''}`, 's'),
  english,
})

let compiled: { sentences: Pattern[]; steps: Pattern[] } | undefined
/** Sentences with values match whole; the later steps of a path („{} › Maske“) match at the start of a step. */
function patterns() {
  if (compiled) return compiled
  const sentences: Pattern[] = [], steps: Pattern[] = []
  for (const [german, english] of Object.entries(engineSentences)) {
    if (german.startsWith(SLOT + STEP)) steps.push(compile(german.slice(SLOT.length + STEP.length), english.slice(SLOT.length + STEP.length), false))
    else if (german.includes(SLOT)) sentences.push(compile(german, english, true))
  }
  return compiled = { sentences, steps }
}

const fill = (english: string, values: readonly string[]) => {
  let index = 0
  return english.replace(/\{\}/g, () => values[index++] ?? '')
}

/** A value inside a sentence may itself be a sentence, a path or a list of font names. */
function value(text: string): string {
  const said = english(text)
  if (said !== text || !text.includes(', ')) return said
  return text.split(', ').map(english).join(', ')
}

function step(text: string): string {
  const known = engineSentences[text]
  if (known !== undefined) return known
  for (const { match, english: template } of patterns().steps) {
    const found = match.exec(text)
    if (found) return fill(template, found.slice(1).map(value)) + text.slice(found[0].length)
  }
  return text
}

function english(sentence: string): string {
  const known = engineSentences[sentence]
  if (known !== undefined) return known
  if (sentence.includes(STEP)) {
    const [first, ...rest] = sentence.split(STEP)
    return [english(first), ...rest.map(step)].join(STEP)
  }
  for (const { match, english: template } of patterns().sentences) {
    const found = match.exec(sentence)
    if (found) return fill(template, found.slice(1).map(value))
  }
  return sentence
}

export function engineText(sentence: string, locale: Locale = getLocale()): string {
  return locale === 'de' ? sentence : english(sentence)
}
