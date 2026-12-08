/** T21.8: when a character exists nowhere in the paragraph's typeface, a plain
 * stand-in the font does have (ß → ss, „“ → ", – → -) is offered as a one-click
 * suggestion. Never applied without the person's click. */

const DOUBLE = ['"', "'"], SINGLE = ["'"], DASH = ['-'], SPACE = [' ']
const ALTERNATIVES: Readonly<Record<string, readonly string[]>> = {
  'ß': ['ss'], 'ẞ': ['SS'],
  'ä': ['ae'], 'ö': ['oe'], 'ü': ['ue'], 'Ä': ['Ae'], 'Ö': ['Oe'], 'Ü': ['Ue'],
  '„': DOUBLE, '“': DOUBLE, '”': DOUBLE, '«': DOUBLE, '»': DOUBLE, '″': DOUBLE,
  '‚': SINGLE, '‘': SINGLE, '’': SINGLE, '‹': SINGLE, '›': SINGLE, '′': SINGLE,
  '–': DASH, '—': DASH, '‒': DASH, '―': DASH, '−': DASH, '‐': DASH, '‑': DASH,
  '…': ['...'],
  '\u00a0': SPACE, '\u202f': SPACE, '\u2009': SPACE, '\u2007': SPACE,
  'ﬁ': ['fi'], 'ﬂ': ['fl'], 'ﬀ': ['ff'], 'ﬃ': ['ffi'], 'ﬄ': ['ffl'],
}

export interface Swap { from: string; to: string; count: number }

/** The text with every missing character replaced by its first stand-in that
 * the font has, or null when one of them has none. */
export function substituteSuggestion(text: string, missing: readonly string[], stillMissing: (text: string) => readonly string[]): { text: string; swaps: Swap[] } | null {
  let out = text
  const swaps: Swap[] = []
  for (const from of missing) {
    const to = (ALTERNATIVES[from] ?? []).find(alt => !stillMissing(alt).length)
    if (to === undefined) return null
    const count = out.split(from).length - 1
    out = out.split(from).join(to)
    swaps.push({ from, to, count })
  }
  return stillMissing(out).length ? null : { text: out, swaps }
}
