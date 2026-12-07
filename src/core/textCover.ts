// Which text a redaction area covers, glyph by glyph and word by word, and the area that covers every
// line and word it touches in full. Framework-free (ADR-004); the caller dispatches changed marks as one command.
import type { Redaction } from './redactions'
import { fragmentRange, visibleFragments, WORD_GAP, type SearchFragment } from './search'

/** A drawn character's box, or an area, in displayed page points with the origin at the top left (like search geometry). */
export interface GlyphBox {
  left: number; top: number; right: number; bottom: number
  /** The word or number group the glyph belongs to on its page; without it the glyph stands alone. */
  word?: number
  /** Font size in page units, where the PDF says it. */
  size?: number
}

/** How much of a glyph, or of the text under an area, is covered. */
export type Cover = 'full' | 'partial' | 'none'

/** How a cut area leaves text readable: `line` cuts glyphs in height, `word` ends inside a word or number group. */
export type Cut = 'line' | 'word'

export interface TextCoverage {
  /** `none`: no glyph touched; `partial`: a glyph cut or a word only partly covered; `full`: every touched word covered whole. */
  cover: Cover
  /** Glyphs covered whole and glyphs cut. */
  full: number
  partial: number
  cut: Cut | null
}

interface PageText { glyphs: readonly GlyphBox[]; size: { width: number; height: number } }

/** Touching an edge, or a hair of estimation noise, neither cuts nor misses a glyph. In points. */
const TOLERANCE = 0.25

export function glyphCover(area: GlyphBox, glyph: GlyphBox): Cover {
  const across = Math.min(area.right, glyph.right) - Math.max(area.left, glyph.left)
  const down = Math.min(area.bottom, glyph.bottom) - Math.max(area.top, glyph.top)
  if (across <= TOLERANCE || down <= TOLERANCE) return 'none'
  const whole = area.left <= glyph.left + TOLERANCE && area.right >= glyph.right - TOLERANCE &&
    area.top <= glyph.top + TOLERANCE && area.bottom >= glyph.bottom - TOLERANCE
  return whole ? 'full' : 'partial'
}

const union = (a: GlyphBox, b: GlyphBox): GlyphBox =>
  ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })

/** Each glyph's unit: the box of its whole word, or the glyph itself when it belongs to none. */
export function wordBoxes(glyphs: readonly GlyphBox[]): GlyphBox[] {
  const words = new Map<number, GlyphBox>()
  for (const glyph of glyphs) if (glyph.word !== undefined) words.set(glyph.word, words.has(glyph.word) ? union(words.get(glyph.word)!, glyph) : glyph)
  const seen = new Set<number>()
  return glyphs.flatMap(glyph => {
    if (glyph.word === undefined) return [glyph]
    if (seen.has(glyph.word)) return []
    seen.add(glyph.word)
    return [words.get(glyph.word)!]
  })
}

const cutInHeight = (area: GlyphBox, glyph: GlyphBox) => area.top > glyph.top + TOLERANCE || area.bottom < glyph.bottom - TOLERANCE

export function textCoverage(area: GlyphBox, glyphs: readonly GlyphBox[]): TextCoverage {
  let full = 0, partial = 0, line = false
  for (const glyph of glyphs) {
    const cover = glyphCover(area, glyph)
    if (cover === 'full') full++
    else if (cover === 'partial') {
      partial++
      if (cutInHeight(area, glyph)) line = true
    }
  }
  const word = wordBoxes(glyphs).some(unit => glyphCover(area, unit) === 'partial')
  const cut: Cut | null = line ? 'line' : partial || word ? 'word' : null
  return { cover: cut ? 'partial' : full ? 'full' : 'none', full, partial, cut }
}

/** Grows the area over every word it cuts until it cuts none: touched lines in full height, no word cut at either end. */
export function snapToText(area: GlyphBox, glyphs: readonly GlyphBox[]): GlyphBox {
  const whole = wordBoxes(glyphs)
  let snapped = { left: area.left, top: area.top, right: area.right, bottom: area.bottom }
  for (let grown = true; grown;) {
    grown = false
    for (const unit of whole) {
      if (glyphCover(snapped, unit) !== 'partial') continue
      snapped = union(snapped, unit)
      grown = true
    }
  }
  return snapped
}

interface Drawn { box: GlyphBox; char: string; space: boolean; lineBreak: boolean }

const sameLine = (a: GlyphBox, b: GlyphBox) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2
const gap = (a: GlyphBox, b: GlyphBox) => b.left - a.right
/** Digit groups of an IBAN or a phone number stand a single space apart; a table column much further. */
const GROUP_GAP = 0.6
const DIGIT = /\p{N}/u

/** Words: glyphs on one line without whitespace or a visible gap between them. Number groups: neighbouring
 * words with a digit each, one space apart on the same line, like „DE89 3704 0044 0532 0130 00,“. */
function assignWords(drawn: readonly Drawn[]): void {
  const words: { glyphs: Drawn[]; digit: boolean }[] = []
  let previous: Drawn | null = null
  for (const glyph of drawn) {
    const height = glyph.box.bottom - glyph.box.top
    const joins = previous && !glyph.space && !glyph.lineBreak && sameLine(previous.box, glyph.box) && Math.abs(gap(previous.box, glyph.box)) <= height * WORD_GAP
    if (joins) words[words.length - 1].glyphs.push(glyph)
    else words.push({ glyphs: [glyph], digit: false })
    if (DIGIT.test(glyph.char)) words[words.length - 1].digit = true
    previous = glyph
  }
  let id = -1
  words.forEach((word, index) => {
    const before = words[index - 1], first = word.glyphs[0]
    const last = before?.glyphs[before.glyphs.length - 1], height = first.box.bottom - first.box.top
    const group = before && last && word.digit && before.digit && !first.lineBreak && sameLine(last.box, first.box) &&
      gap(last.box, first.box) >= 0 && gap(last.box, first.box) <= height * GROUP_GAP
    if (!group) id++
    for (const glyph of word.glyphs) glyph.box.word = id
  })
}

/** One box per drawn character of the page text, with its word; spaces and characters outside the page or a crop are left out. */
export function pageGlyphs(fragments: readonly SearchFragment[], size: PageText['size']): GlyphBox[] {
  const drawn: Drawn[] = []
  let space = false, lineBreak = false
  for (const fragment of visibleFragments([...fragments], size)) {
    for (let i = 0; i < fragment.text.length;) {
      const char = String.fromCodePoint(fragment.text.codePointAt(i)!)
      if (char === '\0' || /\s/u.test(char)) space = true
      else {
        const quad = fragmentRange(fragment, i, i + char.length), xs = quad.map(p => p.x), ys = quad.map(p => p.y)
        const box: GlyphBox = { left: Math.max(0, Math.min(...xs)), top: Math.max(0, Math.min(...ys)), right: Math.min(size.width, Math.max(...xs)), bottom: Math.min(size.height, Math.max(...ys)) }
        if ([box.left, box.top, box.right, box.bottom].every(Number.isFinite) && box.right > box.left && box.bottom > box.top) {
          if (fragment.size) box.size = fragment.size
          drawn.push({ box, char, space, lineBreak })
          space = lineBreak = false
        } else space = true
      }
      i += char.length
    }
    if (fragment.breakAfter) lineBreak = true
  }
  assignWords(drawn)
  return drawn.map(glyph => glyph.box)
}

/** A pending mark (origin at the bottom) as an area with the origin at the top. */
export const markArea = (mark: Pick<Redaction, 'x' | 'y' | 'width' | 'height'>, pageHeight: number): GlyphBox =>
  ({ left: mark.x, right: mark.x + mark.width, top: pageHeight - mark.y - mark.height, bottom: pageHeight - mark.y })

export const markCoverage = (mark: Redaction, glyphs: readonly GlyphBox[], pageHeight: number): TextCoverage => textCoverage(markArea(mark, pageHeight), glyphs)
export const markCover = (mark: Redaction, glyphs: readonly GlyphBox[], pageHeight: number): Cover => markCoverage(mark, glyphs, pageHeight).cover

/** The mark grown over the lines and words it cuts, on the page; a mark without text stays as it is. */
export function snapMark<T extends Pick<Redaction, 'x' | 'y' | 'width' | 'height'>>(mark: T, glyphs: readonly GlyphBox[], size: PageText['size']): T {
  const area = snapToText(markArea(mark, size.height), glyphs)
  const left = Math.max(0, area.left), right = Math.min(size.width, area.right), top = Math.max(0, area.top), bottom = Math.min(size.height, area.bottom)
  if (left === mark.x && right === mark.x + mark.width && top === size.height - mark.y - mark.height && bottom === size.height - mark.y) return mark
  return { ...mark, x: left, y: size.height - bottom, width: right - left, height: bottom - top }
}

/** „Zeile/Wort ganz abdecken“: every mark that cuts text covers its lines and words in full; the others stay. */
export function coverLines(marks: readonly Redaction[], text: ReadonlyMap<string, PageText>): Redaction[] {
  return marks.map(mark => {
    const page = text.get(mark.pageId)
    return page && markCover(mark, page.glyphs, page.size.height) === 'partial' ? snapMark(mark, page.glyphs, page.size) : mark
  })
}
