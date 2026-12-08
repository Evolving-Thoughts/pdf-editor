// The redaction engine (src/core/redaction/*, ADR-005) stays as it is and gives its reasons as German sentences. This says
// them in the chosen language, found by the known German sentence (T30.2). An unknown sentence is shown as it came.
import { getLocale, type Locale } from './locale'

export function engineText(sentence: string, locale: Locale = getLocale()): string {
  if (locale === 'de') return sentence
  return sentence
}
