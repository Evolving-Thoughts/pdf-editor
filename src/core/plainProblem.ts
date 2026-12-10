// A failure reason in words people use (T26.14): deep technical reasons (fonts, data streams, form kinds, programming
// errors) become one everyday sentence; the reason itself stays readable under „Mehr dazu“. Framework-free.
import { msg, say, type Msg, type Text } from '../i18n'
import { engineText } from '../i18n/engine'

export interface PlainProblem {
  text: string
  /** The reason as the code gave it, for „Mehr dazu“; null when the text already is that reason. */
  more: string | null
}

const TECHNICAL = /Type ?[013]|TrueType|OpenType|CFF|CID|FontFile|CharProcs|CMap|cmap|glyf|XFA|XMP|AcroForm|Datenstrom|Stream|Filter|Flate|xref|trailer|PDF[A-Z][a-z]+|\w+Error\b|undefined|\bnull\b|NaN|\(reading|\b(?:is|are|not|cannot|failed|invalid|unexpected|of|the)\b/i
const KINDS: [RegExp, Msg][] = [
  [/Schrift|Font|Type ?[013]|TrueType|OpenType|CFF|CID|CharProcs|CMap|glyf|Glyph/i, msg('export.problem.font')],
  [/XFA|AcroForm|Formular/i, msg('export.problem.form')],
  [/Datenstrom|Stream|Filter|Flate|xref|trailer|Objekt/i, msg('export.problem.data')],
]
const UNEXPECTED = msg('export.problem.unexpected')

/**
 * `message`: a core text, or a sentence of the engine or of a library. It is sorted by its German wording; the text is said
 * in the chosen language. `after`: what that means for the user's work, e.g. „Es wurde nichts geschwärzt.“, added to a rewritten reason.
 */
export function plainProblem(message: Text, after: string): PlainProblem {
  const reason = (typeof message === 'string' ? message : say(message, 'de')).trim()
  const shown = () => (typeof message === 'string' ? engineText(reason) : say(message))
  if (!reason) return { text: `${say(UNEXPECTED)} ${after}`, more: null }
  if (!TECHNICAL.test(reason)) return { text: shown(), more: null }
  const kind = KINDS.find(([pattern]) => pattern.test(reason))?.[1] ?? UNEXPECTED
  return { text: `${say(kind)} ${after}`, more: shown() }
}
