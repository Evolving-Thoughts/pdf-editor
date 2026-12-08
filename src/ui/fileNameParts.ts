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

/**
 * How the name fits its room, from most to least room (T26.11): whole; a readable start, „…“ and the last word
 * („Mietvertrag… endgültig.pdf“); the start given up for the last words („…Wohnung Garten.pdf“); the same without
 * „.pdf“, which stays in the tooltip (`bare`); only the start (`start`), never „…“ right before „.pdf“.
 */
export type NameFit = 'whole' | 'word' | 'end' | 'bare' | 'start'
/** What the file button shows: `head + word + extension`. */
export interface ShownName { fit: NameFit; head: string; word: string; extension: string }
/** Characters of the start that stay readable beside the last word (T24.7). */
const MIN_HEAD = 10

/** The name for `room` pixels, measured with `width` (in the font it is shown in). */
export function shortenName(name: string, room: number, width: (text: string) => number): ShownName {
  const { head, word, extension } = fileNameParts(name), stem = head + word
  if (width(name) <= room) return { fit: 'whole', head: stem, word: '', extension }
  if (word) {
    // „Mietvertrag … unterschrieben“: a space the name had before the last word stays after „…“.
    const space = /\s$/.test(head) ? ' ' : '', rest = width(space + word + extension)
    if (width(head.slice(0, MIN_HEAD).trimEnd() + '…') + rest <= room)
      return { fit: 'word', head: shortenStart(head, room - rest, width) + space, word, extension }
    // The last words, as many whole ones as fit: from the longest suffix that starts a word down to the last word.
    const tails: string[] = []
    for (let index = 1; index < head.length; index++) if (BREAK.test(stem[index - 1]) && !BREAK.test(stem[index])) tails.push(stem.slice(index))
    for (const [fit, ending] of [['end', extension], ['bare', '']] as const) {
      const tail = [...tails, word].find(text => width('…' + text + ending) <= room)
      if (tail) return { fit, head: '…', word: tail, extension: ending }
    }
  }
  return { fit: 'start', head: shortenStart(stem, room, width), word: '', extension: '' }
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
