/** Names up to this length are never split. */
const SHORT = 16
/** How far from the end the kept words may start, at a word break. */
const WINDOW = 13
const BREAK = /[\s_\-–.(]/

/**
 * A file name in three parts for shortening in the middle (T23.6, T24.7): the head may end in „…“; the last words and
 * the extension stay readable, and the last word is never cut into a piece. `head + word + extension` is the whole name.
 */
export function fileNameParts(name: string): { head: string; word: string; extension: string } {
  const extension = /\.[A-Za-z0-9]{1,5}$/.exec(name)?.[0] ?? ''
  const stem = name.slice(0, name.length - extension.length)
  if (name.length <= SHORT) return { head: '', word: stem, extension }
  let start = -1
  for (let index = Math.max(1, stem.length - WINDOW); index < stem.length - 1; index++)
    if (BREAK.test(stem[index])) { start = index + 1; break }
  // A last word longer than the window stays whole: after the last break, or not at all.
  if (start < 0) for (let index = stem.length - 2; index >= 1; index--)
    if (BREAK.test(stem[index])) { start = index + 1; break }
  if (start < 0) start = stem.length
  return { head: stem.slice(0, start), word: stem.slice(start), extension }
}

/** How the name fits its room: whole, the start shortened before the last word, or only the start shortened before the extension. */
export type NameFit = 'whole' | 'word' | 'start'

/** `room` and the natural widths in pixels; `minHead` is the least of the start that stays readable beside the last word. */
export function nameFit(room: number, sizes: { stem: number; word: number; extension: number; minHead: number }): NameFit {
  if (sizes.stem + sizes.extension <= room) return 'whole'
  return sizes.word > 0 && sizes.minHead + sizes.word + sizes.extension <= room ? 'word' : 'start'
}

/**
 * The start cut to the longest piece that fits `room` together with „…“ (T25.6). CSS `text-overflow` cuts at the
 * last whole glyph and leaves its rest as a gap before the following part; a measured cut ends right at the ellipsis.
 */
export function shortenStart(text: string, room: number, width: (text: string) => number): string {
  if (width(text) <= room) return text
  let low = 0, high = text.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (width(text.slice(0, middle).trimEnd() + '…') <= room) low = middle
    else high = middle - 1
  }
  return text.slice(0, low).trimEnd() + '…'
}
