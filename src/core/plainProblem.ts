// A failure reason in words people use (T26.14): deep technical reasons (fonts, data streams, form kinds, programming
// errors) become one everyday sentence; the reason itself stays readable under „Mehr dazu“. Framework-free.

export interface PlainProblem {
  text: string
  /** The reason as the code gave it, for „Mehr dazu“; null when the text already is that reason. */
  more: string | null
}

const TECHNICAL = /Type ?[013]|TrueType|OpenType|CFF|CID|FontFile|CharProcs|CMap|cmap|glyf|XFA|XMP|AcroForm|Datenstrom|Stream|Filter|Flate|xref|trailer|PDF[A-Z][a-z]+|\w+Error\b|undefined|\bnull\b|NaN|\(reading|\b(?:is|are|not|cannot|failed|invalid|unexpected|of|the)\b/i
const KINDS: [RegExp, string][] = [
  [/Schrift|Font|Type ?[013]|TrueType|OpenType|CFF|CID|CharProcs|CMap|glyf|Glyph/i, 'Eine Schrift in dieser PDF ist so gebaut, dass die App sie nicht sicher verarbeiten kann.'],
  [/XFA|AcroForm|Formular/i, 'Diese PDF enthält eine Formularart, die die App nicht verarbeiten kann.'],
  [/Datenstrom|Stream|Filter|Flate|xref|trailer|Objekt/i, 'Ein Teil der PDF-Daten ist beschädigt oder ungewöhnlich gespeichert.'],
]
const UNEXPECTED = 'Etwas Unerwartetes ist passiert.'

/** `after`: what that means for the user's work, e.g. „Es wurde nichts geschwärzt.“, added to a rewritten reason. */
export function plainProblem(message: string, after: string): PlainProblem {
  const reason = message.trim()
  if (!reason) return { text: `${UNEXPECTED} ${after}`, more: null }
  if (!TECHNICAL.test(reason)) return { text: reason, more: null }
  const kind = KINDS.find(([pattern]) => pattern.test(reason))?.[1] ?? UNEXPECTED
  return { text: `${kind} ${after}`, more: reason }
}
