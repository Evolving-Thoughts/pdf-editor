// Which text a redaction area covers, glyph by glyph and word by word, and the area that covers every
// line and word it touches in full. Framework-free (ADR-004); the caller dispatches changed marks as one command.
import type { PixelMargin, Redaction } from './redactions'
import type { StandardFont } from './textboxes'
import { createId } from './model'
import type { PageText as FullPageText } from './textCache'
import { fragmentRange, HYPHEN, visibleFragments, WORD_GAP, type SearchFragment } from './search'
import type { PageTextRect } from './rects'
import { initialGlyphs, wordUnits } from './initials'

/** A drawn character's box, or an area, in displayed page points with the origin at the top left (like search geometry). */
export interface GlyphBox extends PageTextRect {
  /** The word or number group the glyph belongs to on its page; without it the glyph stands alone. */
  word?: number
  /** A word divided at the end of a line („Miet-“ ⏎ „vertrag“): every piece shares this id, each keeps its own `word`. */
  joins?: number
  /** Font size in page units, where the PDF says it. */
  size?: number
  /** The baseline from the top of the page, where the PDF says it. */
  baseline?: number
  /** The nearest of the three fonts a new textbox can take, where the PDF says its family. */
  font?: StandardFont
  /** The character drawn, where the page text says it. */
  char?: string
  /** Drawn by one glyph together with its neighbours (a ligature such as „ﬁ“): it cannot stand alone. */
  ligature?: boolean
}

/** An area over the page text; `margin`: where it was cut short of a neighbouring line, yet covers its own glyphs. */
export interface CoverArea extends PageTextRect { margin?: PixelMargin }

/** How much of a glyph, or of the text under an area, is covered. */
export type Cover = 'full' | 'partial' | 'none'

/** How a cut area leaves text readable: `line` cuts glyphs in height, `word` ends inside a word or number group. */
export type Cut = 'line' | 'word'

interface TextCoverage {
  /** `none`: no glyph touched; `partial`: a glyph cut or a word only partly covered; `full`: every touched word covered whole. */
  cover: Cover
  /** Glyphs covered whole and glyphs cut. */
  full: number
  partial: number
  cut: Cut | null
}

type PageText = Pick<FullPageText, 'glyphs' | 'size'>

/** Touching an edge, or a hair of estimation noise, neither cuts nor misses a glyph. In points. */
const TOLERANCE = 0.25

const upTo = (area: CoverArea) => area.top - (area.margin?.above ?? 0)
const downTo = (area: CoverArea) => area.bottom + (area.margin?.below ?? 0)

export function glyphCover(area: CoverArea, glyph: GlyphBox): Cover {
  const across = Math.min(area.right, glyph.right) - Math.max(area.left, glyph.left)
  const down = Math.min(area.bottom, glyph.bottom) - Math.max(area.top, glyph.top)
  if (across <= TOLERANCE || down <= TOLERANCE) return 'none'
  const whole = area.left <= glyph.left + TOLERANCE && area.right >= glyph.right - TOLERANCE &&
    !cutInHeight(area, glyph)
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

const cutInHeight = (area: CoverArea, glyph: GlyphBox) => upTo(area) > glyph.top + TOLERANCE || downTo(area) < glyph.bottom - TOLERANCE

/** The pieces of each word divided at a line end, one box per piece. */
function dividedWords(glyphs: readonly GlyphBox[]): GlyphBox[][] {
  const pieces = new Map<number, Map<number, GlyphBox>>()
  for (const glyph of glyphs) {
    if (glyph.joins === undefined || glyph.word === undefined) continue
    const word = pieces.get(glyph.joins) ?? new Map<number, GlyphBox>()
    word.set(glyph.word, word.has(glyph.word) ? union(word.get(glyph.word)!, glyph) : glyph)
    pieces.set(glyph.joins, word)
  }
  return [...pieces.values()].map(word => [...word.values()])
}

/** `others`: the page's other areas; a piece of a divided word under one of them counts as covered. `keepsInitials` (T39.12):
 *  the area leaves initials standing on purpose, so a word it covers but for them is no cut (`initialsCut`). */
export function textCoverage(area: CoverArea, glyphs: readonly GlyphBox[], others: readonly CoverArea[] = [], keepsInitials = false): TextCoverage {
  let full = 0, partial = 0, line = false
  for (const glyph of glyphs) {
    const cover = glyphCover(area, glyph)
    if (cover === 'full') full++
    else if (cover === 'partial') {
      partial++
      if (cutInHeight(area, glyph)) line = true
    }
  }
  const covered = (piece: GlyphBox) => glyphCover(area, piece) === 'full' || others.some(other => glyphCover(other, piece) === 'full')
  const word = (wordBoxes(glyphs).some(unit => glyphCover(area, unit) === 'partial') ||
    dividedWords(glyphs).some(pieces => pieces.some(piece => glyphCover(area, piece) !== 'none') && !pieces.every(covered))) &&
    (!keepsInitials || initialsCut(area, glyphs, others))
  const cut: Cut | null = line ? 'line' : partial || word ? 'word' : null
  return { cover: cut ? 'partial' : full ? 'full' : 'none', full, partial, cut }
}

/** For an area that keeps initials: whether it still cuts a word. It does not only when every word it touches is, but for
 *  its initials, covered whole by it or the page's other areas, and it touches none of those initials. Cutting a glyph
 *  itself is counted apart (`partial`) and stays a cut. */
function initialsCut(area: CoverArea, glyphs: readonly GlyphBox[], others: readonly CoverArea[]): boolean {
  const initials = initialGlyphs(glyphs)
  const covered = (glyph: GlyphBox) => glyphCover(area, glyph) === 'full' || others.some(other => glyphCover(other, glyph) === 'full')
  return wordUnits(glyphs).some(unit => unit.some(glyph => glyphCover(area, glyph) !== 'none') &&
    !unit.every(glyph => initials.has(glyph) ? glyphCover(area, glyph) === 'none' : covered(glyph)))
}

/** A word that reaches out over the start of the frame and lies in it by less than half stays outside: the start moves in
 * past it, unless nothing would be left in the frame then. */
function startInside(area: CoverArea, units: readonly GlyphBox[]): CoverArea {
  let left = area.left
  for (const unit of units) {
    if (unit.left >= area.left - TOLERANCE || glyphCover(area, unit) !== 'partial') continue
    const inside = (Math.min(area.right, unit.right) - area.left) / (unit.right - unit.left)
    if (inside < 0.5) left = Math.max(left, unit.right)
  }
  if (left === area.left || left >= area.right) return area
  const moved = { ...area, left }
  return units.some(unit => glyphCover(moved, unit) !== 'none') ? moved : area
}

/** Grows the area over every word it cuts until it cuts none: touched lines in full height, no word cut at either end.
 * Only a word barely touched at the start is left out instead (`startInside`). */
export function snapToText(area: CoverArea, glyphs: readonly GlyphBox[]): CoverArea {
  const whole = wordBoxes(glyphs)
  const { left, top, right, bottom, margin } = startInside(area, whole)
  let snapped: CoverArea = { left, top, right, bottom, ...(margin ? { margin } : {}) }
  for (let grown = true; grown;) {
    grown = false
    for (const unit of whole) {
      if (glyphCover(snapped, unit) !== 'partial') continue
      snapped = over(snapped, unit)
      grown = true
    }
  }
  return snapped
}

/** The area grown over the word; one that was cut short of a neighbouring line keeps its edge there where that covers the word. */
function over(area: CoverArea, unit: GlyphBox): CoverArea {
  if (!area.margin) return union(area, unit)
  const { margin, ...grown } = { ...area, left: Math.min(area.left, unit.left), right: Math.max(area.right, unit.right) }
  return cutInHeight(area, unit) ? union(grown, unit) : { ...grown, margin }
}

/** How far an area stays off a neighbouring word, in points: touching its box would remove it. */
const CLEARANCE = 0.1
/** The most of a glyph's height that tight line spacing may take (7 pt text on 6 pt lines: 27 %): more is text set over the word, which is covered with it. */
const MOST_CUT = 0.3
/** Words this far apart or less, in points, may really touch: where one ends is only estimated. */
const LEAST_GAP = 0.5

/** The area for text whose own box is `core`, `padded` with the usual margin: over the words `core` touches and up to, not
 *  over, the words around them. Null when there is no room between them. */
function between(core: PageTextRect, padded: PageTextRect, units: readonly GlyphBox[], glyphs: readonly GlyphBox[]): CoverArea | null {
  const middle = (box: PageTextRect) => (box.top + box.bottom) / 2
  const inLine = (unit: GlyphBox) => middle(unit) > core.top && middle(unit) < core.bottom || middle(core) > unit.top && middle(core) < unit.bottom
  const across = (a: PageTextRect, b: PageTextRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const own = units.filter(unit => inLine(unit) && across(core, unit) > TOLERANCE)
  if (!own.length) return null
  const words = own.reduce(union), wanted: PageTextRect = union(padded, words)
  let { left, top, right, bottom } = wanted
  for (const unit of units) {
    if (own.includes(unit)) continue
    if (inLine(unit)) {
      if (across(wanted, unit) <= 0) continue
      const after = middleX(unit) > middleX(words), gap = after ? unit.left - words.right : words.left - unit.right
      if (gap < LEAST_GAP) return null
      if (after) right = Math.min(right, words.right + gap / 2)
      else left = Math.max(left, words.left - gap / 2)
    } else if (across(wanted, unit) > -LEAST_GAP && unit.top < wanted.bottom && unit.bottom > wanted.top) {
      if (middle(unit) < middle(words)) top = Math.max(top, unit.bottom + CLEARANCE)
      else bottom = Math.min(bottom, unit.top - CLEARANCE)
    }
  }
  // Glyph by glyph: that share of a word's height can be all of a small raised or lowered figure in it.
  const inside = (glyph: GlyphBox) => own.some(unit => glyph.left >= unit.left && glyph.right <= unit.right && glyph.top >= unit.top && glyph.bottom <= unit.bottom)
  if ([...own, ...glyphs.filter(inside)].some(box => Math.max(top - box.top, box.bottom - bottom) > (box.bottom - box.top) * MOST_CUT)) return null
  const margin = { above: top - wanted.top, below: wanted.bottom - bottom }
  return { left, top, right, bottom, ...(margin.above > 0 || margin.below > 0 ? { margin } : {}) }
}
const middleX = (box: PageTextRect) => (box.left + box.right) / 2

/** Half a point around a piece of a divided word, so its glyphs lie inside, not on the edge. */
const PIECE_PAD = 0.5

/** The snapped area first, then one area for every piece of a divided word it covers only in part: the other half on
 * the next line gets its own area instead of everything in between. */
export function snapAreas(area: CoverArea, glyphs: readonly GlyphBox[]): CoverArea[] {
  return withPieces(snapToText(area, glyphs), glyphs, snapToText)
}

/** The areas for found or selected text: `core` is the text's own box, `padded` the same with the usual margin. They cover
 * whole words, but unlike a drawn frame they end before the lines around the text, however tightly those are set. */
export function textAreas(core: PageTextRect, padded: PageTextRect, glyphs: readonly GlyphBox[]): CoverArea[] {
  const units = wordBoxes(glyphs), area = between(core, padded, units, glyphs)
  if (!area) return snapAreas(padded, glyphs)
  return withPieces(area, glyphs, (padding, _, piece) => between(piece, padding, units, glyphs) ?? snapToText(padding, glyphs))
}

function withPieces(first: CoverArea, glyphs: readonly GlyphBox[], place: (padded: PageTextRect, glyphs: readonly GlyphBox[], piece: GlyphBox) => CoverArea): CoverArea[] {
  const areas = [first]
  for (const pieces of dividedWords(glyphs)) {
    if (!pieces.some(piece => glyphCover(areas[0], piece) !== 'none')) continue
    for (const piece of pieces) {
      if (areas.some(placed => glyphCover(placed, piece) === 'full')) continue
      areas.push(place({ left: piece.left - PIECE_PAD, top: piece.top - PIECE_PAD, right: piece.right + PIECE_PAD, bottom: piece.bottom + PIECE_PAD }, glyphs, piece))
    }
  }
  return areas
}

interface Drawn { box: GlyphBox; char: string; space: boolean; lineBreak: boolean }

const sameLine = (a: GlyphBox, b: GlyphBox) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2
const gap = (a: GlyphBox, b: GlyphBox) => b.left - a.right
/** Digit groups of an IBAN or a phone number stand a single space apart; a table column much further. */
const GROUP_GAP = 0.6
const DIGIT = /\p{N}/u, LETTER = /\p{L}/u, SMALL_LETTER = /\p{Ll}/u
/** A group that ends in punctuation („… 0130 00,“) is complete: the next number on the line is something else. */
const GROUP_END = /[,;:.)\]]/u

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
    const group = before && last && word.digit && before.digit && !first.lineBreak && !GROUP_END.test(last.char) && sameLine(last.box, first.box) &&
      gap(last.box, first.box) >= 0 && gap(last.box, first.box) <= height * GROUP_GAP
    if (!group) id++
    for (const glyph of word.glyphs) glyph.box.word = id
  })
  words.forEach((word, index) => {
    const next = words[index + 1], tail = word.glyphs.slice(-2)
    if (!next || tail.length < 2 || !HYPHEN.test(tail[1].char) || !LETTER.test(tail[0].char) || !SMALL_LETTER.test(next.glyphs[0].char)) return
    if (!next.glyphs[0].lineBreak && sameLine(tail[1].box, next.glyphs[0].box)) return
    const joins = word.glyphs[0].box.joins ?? word.glyphs[0].box.word
    for (const glyph of [...word.glyphs, ...next.glyphs]) glyph.box.joins = joins
  })
}

/** One box per drawn character of the page text, with its word; spaces and characters outside the page or a crop are left out. */
export function pageGlyphs(fragments: readonly SearchFragment[], size: PageText['size']): GlyphBox[] {
  const drawn: Drawn[] = []
  let space = false, lineBreak = false
  for (const fragment of visibleFragments([...fragments], size)) {
    for (let i = 0; i < fragment.text.length;) {
      const char = String.fromCodePoint(fragment.text.codePointAt(i)!)
      // A character without width of its own (an accent over the letter before it) stands in its word, not between two.
      if (char === '\0' || /\s/u.test(char)) space = true
      else {
        const quad = fragmentRange(fragment, i, i + char.length), xs = quad.map(p => p.x), ys = quad.map(p => p.y)
        const box: GlyphBox = { left: Math.max(0, Math.min(...xs)), top: Math.max(0, Math.min(...ys)), right: Math.min(size.width, Math.max(...xs)), bottom: Math.min(size.height, Math.max(...ys)) }
        if ([box.left, box.top, box.right, box.bottom].every(Number.isFinite) && box.right > box.left && box.bottom > box.top) {
          box.char = char
          if (fragment.ligatures?.some(([start, end]) => i >= start && i < end)) box.ligature = true
          if (fragment.size) box.size = fragment.size
          if (fragment.font) box.font = fragment.font
          if (fragment.baseline !== undefined) box.baseline = box.top + (box.bottom - box.top) * fragment.baseline
          drawn.push({ box, char, space, lineBreak })
          space = lineBreak = false
        } else if (!(box.right === box.left && box.left > 0 && box.right < size.width && box.bottom > box.top)) space = true
      }
      i += char.length
    }
    if (fragment.breakAfter) lineBreak = true
  }
  assignWords(drawn)
  return drawn.map(glyph => glyph.box)
}

/** A pending mark (origin at the bottom) as an area with the origin at the top. */
export const markArea = (mark: Pick<Redaction, 'x' | 'y' | 'width' | 'height' | 'margin'>, pageHeight: number): CoverArea =>
  ({ left: mark.x, right: mark.x + mark.width, top: pageHeight - mark.y - mark.height, bottom: pageHeight - mark.y, ...(mark.margin ? { margin: mark.margin } : {}) })

/** `others`: the other marks of the same page, which may cover the rest of a word divided at a line end. */
export const markCoverage = (mark: Redaction, glyphs: readonly GlyphBox[], pageHeight: number, others: readonly Redaction[] = []): TextCoverage =>
  textCoverage(markArea(mark, pageHeight), glyphs, others.filter(other => other.pageId === mark.pageId && other !== mark).map(other => markArea(other, pageHeight)), mark.keep === 'initials')
export const markCover = (mark: Redaction, glyphs: readonly GlyphBox[], pageHeight: number, others: readonly Redaction[] = []): Cover => markCoverage(mark, glyphs, pageHeight, others).cover

type Placed = Pick<Redaction, 'x' | 'y' | 'width' | 'height' | 'margin'>
function placeMark<T extends Placed>(mark: T, area: CoverArea, size: PageText['size']): T {
  const left = Math.max(0, area.left), right = Math.min(size.width, area.right), top = Math.max(0, area.top), bottom = Math.min(size.height, area.bottom)
  if (left === mark.x && right === mark.x + mark.width && top === size.height - mark.y - mark.height && bottom === size.height - mark.y) return mark
  const placed = { ...mark, x: left, y: size.height - bottom, width: right - left, height: bottom - top }
  if (!area.margin) delete placed.margin
  return placed
}

/** The mark grown over the lines and words it cuts, on the page; a mark without text stays as it is. */
export function snapMark<T extends Placed>(mark: T, glyphs: readonly GlyphBox[], size: PageText['size']): T {
  return placeMark(mark, snapToText(markArea(mark, size.height), glyphs), size)
}

/** The snapped mark first, then a new mark for each other half of a divided word it covers (`snapAreas`). */
export function snapMarks<T extends Redaction>(mark: T, glyphs: readonly GlyphBox[], size: PageText['size']): T[] {
  const [main, ...rest] = snapAreas(markArea(mark, size.height), glyphs)
  return [placeMark(mark, main, size), ...rest.map(area => placeMark({ ...mark, id: createId() }, area, size))]
}

/** „Zeile/Wort ganz abdecken“: every mark that cuts text covers its lines and words in full; the others stay. */
export function coverLines(marks: readonly Redaction[], text: ReadonlyMap<string, PageText>): Redaction[] {
  return marks.flatMap(mark => {
    const page = text.get(mark.pageId)
    return page && markCover(mark, page.glyphs, page.size.height, marks) === 'partial' ? snapMarks(mark, page.glyphs, page.size) : [mark]
  })
}
