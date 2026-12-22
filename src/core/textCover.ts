// Which text a redaction area covers, glyph by glyph and word by word, and the area that covers every
// line and word it touches in full. Framework-free (ADR-004); the caller dispatches changed marks as one command.
import type { PixelMargin, Redaction } from './redactions'
import type { StandardFont } from './textboxes'
import { createId } from './model'
import type { PageText as FullPageText } from './textCache'
import { fragmentRange, HYPHEN, visibleFragments, WORD_GAP, type SearchFragment, type SearchPoint } from './search'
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
  /** Where the line does not run from left to right across the page: its direction, and the glyph's box with the page turned
   *  so that it does. */
  line?: PageTextRect & { angle: number }
  /** Drawn by one glyph together with its neighbours (a ligature such as „ﬁ“): it cannot stand alone. */
  ligature?: boolean
}

/** An area over the page text; `margin`: where it was cut short of the text beside it, yet covers its own glyphs. */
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
  const whole = area.left - (area.margin?.left ?? 0) <= glyph.left + TOLERANCE && area.right + (area.margin?.right ?? 0) >= glyph.right - TOLERANCE &&
    !cutInHeight(area, glyph)
  return whole ? 'full' : 'partial'
}

/** Covered whole, also where the glyph is too thin to count as touched: an accent without width, a letter cut off by the page's edge. */
const covers = (area: CoverArea, glyph: GlyphBox) => glyphCover(area, glyph) === 'full' ||
  Math.min(glyph.right - glyph.left, glyph.bottom - glyph.top) <= TOLERANCE && area.left - (area.margin?.left ?? 0) <= glyph.left + TOLERANCE &&
  area.right + (area.margin?.right ?? 0) >= glyph.right - TOLERANCE && !cutInHeight(area, glyph)

const union = (a: GlyphBox, b: GlyphBox): GlyphBox =>
  ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })

/** Slanted text: the box around a word of it on the page holds much besides the word. */
const leans = (glyph: GlyphBox) => !!glyph.line && slanted(glyph.line.angle)

/** Each glyph's unit: the box of its whole word, or the glyph itself when it belongs to none or its word runs slanted. */
export function wordBoxes(glyphs: readonly GlyphBox[]): GlyphBox[] {
  const words = new Map<number, GlyphBox>()
  for (const glyph of glyphs) if (glyph.word !== undefined && !leans(glyph)) words.set(glyph.word, words.has(glyph.word) ? union(words.get(glyph.word)!, glyph) : glyph)
  const seen = new Set<number>()
  return glyphs.flatMap(glyph => {
    if (glyph.word === undefined || leans(glyph)) return [glyph]
    if (seen.has(glyph.word)) return []
    seen.add(glyph.word)
    return [words.get(glyph.word)!]
  })
}

const cutInHeight = (area: CoverArea, glyph: GlyphBox) => upTo(area) > glyph.top + TOLERANCE || downTo(area) < glyph.bottom - TOLERANCE

/** The pieces of each word that only counts as covered with all of them: one box per piece of a word divided at a line end,
 *  one per letter of a slanted word. */
function dividedWords(glyphs: readonly GlyphBox[]): GlyphBox[][] {
  const pieces = new Map<string, Map<number | GlyphBox, GlyphBox>>()
  for (const glyph of glyphs) {
    if (glyph.word === undefined || glyph.joins === undefined && !leans(glyph)) continue
    const id = glyph.joins === undefined ? `word ${glyph.word}` : `joined ${glyph.joins}`
    const word = pieces.get(id) ?? new Map<number | GlyphBox, GlyphBox>(), key = leans(glyph) ? glyph : glyph.word
    word.set(key, word.has(key) ? union(word.get(key)!, glyph) : glyph)
    pieces.set(id, word)
  }
  return [...pieces.values()].map(word => [...word.values()])
}

/** `others`: the page's other areas; a piece of a divided word under one of them counts as covered. `keepsInitials` (T39.12):
 *  the area leaves initials standing on purpose, so a word it covers but for them is no cut (`initialsCut`). */
export function textCoverage(area: CoverArea, glyphs: readonly GlyphBox[], others: readonly CoverArea[] = [], keepsInitials = false): TextCoverage {
  let full = 0, partial = 0, line = false
  for (const glyph of glyphs) {
    const cover = glyphCover(area, glyph)
    // Slanted text takes several areas, each short of the letters beside its own.
    if (cover === 'full' || cover === 'partial' && leans(glyph) && others.some(other => glyphCover(other, glyph) === 'full')) full++
    else if (cover === 'partial') {
      partial++
      if (cutInHeight(area, glyph)) line = true
    }
  }
  const covered = (piece: GlyphBox) => covers(area, piece) || others.some(other => covers(other, piece))
  const word = (wordBoxes(glyphs).some(unit => glyphCover(area, unit) === 'partial' && !(leans(unit) && covered(unit))) ||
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
  const whole = wordBoxes(glyphs), slantedWords = new Map<number, GlyphBox[]>()
  for (const glyph of glyphs) if (glyph.word !== undefined && leans(glyph)) slantedWords.set(glyph.word, [...slantedWords.get(glyph.word) ?? [], glyph])
  const { left, top, right, bottom, margin } = startInside(area, whole)
  let snapped: CoverArea = { left, top, right, bottom, ...(margin ? { margin } : {}) }
  for (let grown = true; grown;) {
    grown = false
    for (const unit of whole) {
      if (glyphCover(snapped, unit) !== 'partial') continue
      snapped = over(snapped, unit)
      grown = true
    }
    for (const letters of slantedWords.values()) {
      if (letters.every(letter => glyphCover(snapped, letter) === 'none')) continue
      for (const letter of letters) if (!covers(snapped, letter)) { snapped = over(snapped, letter); grown = true }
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
/** The most of a glyph's height that tight line spacing may take on either side (7 pt text on 6 pt lines: 27 %): more is text set
 *  over the word, such as its own shadow, which is covered with it. */
const MOST_CUT = 0.3
/** The same for both sides together, where a line on one side only reaches further in (the date under the big „W-9“: 34 %). */
const MOST_CUT_ALONE = 0.4
/** The same for a tall sign that reaches over several lines, such as a brace: it can be no second drawing of the word. */
const MOST_CUT_BY_SIGN = 0.7
/** The least height left, in points. */
const LEAST_LEFT = 2.5
/** The same around slanted text, as a share of the letter's height: the file may state a taller box for it than the page text. */
const SLANTED_CLEARANCE = 0.05
/** Words this far apart or less, in points, may really touch: where one ends is only estimated. */
const LEAST_GAP = 0.5

/** The area for text whose own box is `core`, `padded` with the usual margin: over the words `core` touches and up to, not
 *  over, the words around them. Null when there is no room between them. */
function between(core: PageTextRect, padded: PageTextRect, units: readonly GlyphBox[], glyphs: readonly GlyphBox[]): CoverArea | null {
  const middle = (box: PageTextRect) => (box.top + box.bottom) / 2
  const inLine = (unit: GlyphBox) => middle(unit) > core.top && middle(unit) < core.bottom || middle(core) > unit.top && middle(core) < unit.bottom
  const across = (a: PageTextRect, b: PageTextRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left)
  /** A sign that reaches from the word's line over others, its middle in one of those. */
  const signOver = (unit: GlyphBox) => unit.char !== undefined && !LETTER.test(unit.char) && !DIGIT.test(unit.char) && unit.bottom - unit.top >= 2 * (core.bottom - core.top) && !(middle(unit) > core.top && middle(unit) < core.bottom)
  const own = units.filter(unit => inLine(unit) && !signOver(unit) && across(core, unit) > TOLERANCE)
  if (!own.length) return null
  const words = own.reduce(union), wanted: PageTextRect = union(padded, words)
  let { left, top, right, bottom } = wanted, most = MOST_CUT_ALONE
  for (const unit of units) {
    if (own.includes(unit)) continue
    const after = middleX(unit) > middleX(words), gap = after ? unit.left - words.right : words.left - unit.right
    const over = signOver(unit) && gap < LEAST_GAP
    if (inLine(unit) && !over) {
      if (across(wanted, unit) <= 0) continue
      if (gap < LEAST_GAP) return null
      if (after) right = Math.min(right, words.right + gap / 2)
      else left = Math.max(left, words.left - gap / 2)
    } else if (across(wanted, unit) > -LEAST_GAP && unit.top < wanted.bottom && unit.bottom > wanted.top) {
      if (over) most = MOST_CUT_BY_SIGN
      if (middle(unit) < middle(words)) top = Math.max(top, unit.bottom + CLEARANCE)
      else bottom = Math.min(bottom, unit.top - CLEARANCE)
    }
  }
  // Glyph by glyph: that share of a word's height can be all of a small raised or lowered figure in it.
  const inside = (glyph: GlyphBox) => own.some(unit => glyph.left >= unit.left && glyph.right <= unit.right && glyph.top >= unit.top && glyph.bottom <= unit.bottom)
  const tooMuch = (box: PageTextRect) => {
    const above = Math.max(0, top - box.top), below = Math.max(0, box.bottom - bottom), tall = box.bottom - box.top
    return Math.max(above, below) > tall * MOST_CUT && above + below > tall * most
  }
  if ([...own, ...glyphs.filter(inside)].some(tooMuch) || bottom - top < Math.min(LEAST_LEFT, wanted.bottom - wanted.top)) return null
  const margin = { above: top - wanted.top, below: wanted.bottom - bottom }
  return { left, top, right, bottom, ...(margin.above > 0 || margin.below > 0 ? { margin } : {}) }
}
const middleX = (box: PageTextRect) => (box.left + box.right) / 2

/** Slanted text: the areas for the words the quad `text` (its corners in the order of the text) lies on. An area is upright on the page,
 *  so the box around a slanted word also holds letters of the words before and after it: it is cut short of them, as long as
 *  it still reaches every letter of the word, and otherwise divided. Null when a letter cannot be told from its neighbours. */
export function slantedAreas(text: readonly SearchPoint[], pad: number, glyphs: readonly GlyphBox[]): CoverArea[] | null {
  const angle = angleOf(text)
  if (angle === undefined || !slanted(angle)) return null
  const core = turned(text, angle), mine = (glyph: GlyphBox) => !!glyph.line && sameAngle(glyph.line.angle, angle)
  const under = (glyph: GlyphBox) => { const box = glyph.line!, y = (box.top + box.bottom) / 2; return y > core.top && y < core.bottom && Math.min(core.right, box.right) - Math.max(core.left, box.left) > TOLERANCE }
  const words = new Map<number | GlyphBox, GlyphBox[]>()
  const divided = new Set<number>()
  for (const glyph of glyphs) if (mine(glyph) && under(glyph)) { words.set(glyph.word ?? glyph, []); if (glyph.joins !== undefined) divided.add(glyph.joins) }
  if (!words.size) return null
  for (const glyph of glyphs) if (glyph.joins !== undefined && divided.has(glyph.joins) && glyph.word !== undefined) words.set(glyph.word, [])
  for (const glyph of glyphs) words.get(glyph.word ?? glyph)?.push(glyph)
  const own = new Set([...words.values()].flat()), others = glyphs.filter(glyph => !own.has(glyph))
  const areas: CoverArea[] = []
  const place = (letters: readonly GlyphBox[]): boolean => {
    const area = clearOf(letters, pad, others)
    if (area) { areas.push(area); return true }
    const half = letters.length >> 1
    return half > 0 && place(letters.slice(0, half)) && place(letters.slice(half))
  }
  return [...words.values()].every(place) ? areas : null
}

/** The box around slanted letters, cut short of all `others` it touches; null when it would no longer reach each letter. */
function clearOf(letters: readonly GlyphBox[], pad: number, others: readonly GlyphBox[]): CoverArea | null {
  const box = letters.reduce(union), wanted: PageTextRect = { left: box.left - pad, top: box.top - pad, right: box.right + pad, bottom: box.bottom + pad }
  let area = wanted
  const near = others.filter(other => meets(wanted, other)).map(other => { const off = Math.max(CLEARANCE, lineHeight(other) * SLANTED_CLEARANCE); return { left: other.left - off, top: other.top - off, right: other.right + off, bottom: other.bottom + off } })
  const size = (rect: PageTextRect) => (rect.right - rect.left) * (rect.bottom - rect.top)
  while (true) {
    // The one that costs most first: what is cut away for it often frees the others.
    const cuts = near.filter(other => meets(area, other)).map(other => [{ ...area, left: other.right }, { ...area, top: other.bottom }, { ...area, right: other.left }, { ...area, bottom: other.top }]
      .filter(cut => cut.right - cut.left >= LEAST_LEFT && cut.bottom - cut.top >= LEAST_LEFT && letters.every(letter => reaches(cut, letter))).sort((a, b) => size(b) - size(a))[0])
    if (!cuts.length) break
    if (cuts.some(cut => !cut)) return null
    area = cuts.reduce((least, cut) => size(cut) < size(least) ? cut : least)
  }
  return { ...area, margin: { above: area.top - wanted.top, below: wanted.bottom - area.bottom, left: area.left - wanted.left, right: wanted.right - area.right } }
}
const meets = (a: PageTextRect, b: PageTextRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
/** Whether the area reaches the middle of the letter's height: the file may state a lower box for it than the page text. */
function reaches(area: PageTextRect, { line, ...box }: GlyphBox): boolean {
  // Only on the page, where `box` ends: a letter may reach over its edge.
  const inner = { left: Math.max(area.left + LEAST_GAP, box.left), top: Math.max(area.top + LEAST_GAP, box.top), right: Math.min(area.right - LEAST_GAP, box.right), bottom: Math.min(area.bottom - LEAST_GAP, box.bottom) }
  if (!(inner.left < inner.right && inner.top < inner.bottom)) return false
  if (!line) return true
  const points = [{ x: inner.left, y: inner.top }, { x: inner.right, y: inner.top }, { x: inner.right, y: inner.bottom }, { x: inner.left, y: inner.bottom }]
  const quarter = (line.bottom - line.top) / 4
  return overlapping(turnedPoints(points, line.angle), { ...line, top: line.top + quarter, bottom: line.bottom - quarter })
}

/** Whether the turned rectangle `points` and the box overlap: apart along none of the sides of either. */
function overlapping(points: readonly SearchPoint[], box: PageTextRect): boolean {
  const corners = [{ x: box.left, y: box.top }, { x: box.right, y: box.top }, { x: box.right, y: box.bottom }, { x: box.left, y: box.bottom }]
  const axes = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: points[1].x - points[0].x, y: points[1].y - points[0].y }, { x: points[3].x - points[0].x, y: points[3].y - points[0].y }]
  return axes.every(axis => {
    const along = (shape: readonly SearchPoint[]) => shape.map(p => p.x * axis.x + p.y * axis.y), a = along(points), b = along(corners)
    return Math.min(...a) < Math.max(...b) && Math.min(...b) < Math.max(...a)
  })
}

/** Half a point around a piece of a divided word, so its glyphs lie inside, not on the edge. */
const PIECE_PAD = 0.5

/** The snapped area first, then one area for every piece of a divided word it covers only in part: the other half on
 * the next line gets its own area instead of everything in between. */
export function snapAreas(area: CoverArea, glyphs: readonly GlyphBox[]): CoverArea[] {
  return withPieces(snapToText(area, glyphs), glyphs, snapToText)
}

/** The page mirrored along its diagonal: text up or down the page then runs across it. */
const flip = <T extends PageTextRect>(box: T): T => ({ ...box, left: box.top, top: box.left, right: box.bottom, bottom: box.right })

/** The areas for found or selected text: `core` is the text's own box, `padded` the same with the usual margin. They cover
 * whole words, but unlike a drawn frame they end before the lines around the text, however tightly those are set.
 * `upright`: the text runs up or down the page. */
export function textAreas(core: PageTextRect, padded: PageTextRect, glyphs: readonly GlyphBox[], upright = false): CoverArea[] {
  if (upright) return textAreas(flip(core), flip(padded), glyphs.map(flip)).map(({ margin, ...area }) => ({ ...flip(area), ...(margin ? { margin: { above: 0, below: 0, left: margin.above, right: margin.below } } : {}) }))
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

/** The direction of a line as an angle, or undefined where it runs across the page from left to right (as near as `STRAIGHT`). */
function angleOf([from, to]: readonly SearchPoint[]): number | undefined {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  return Number.isFinite(angle) && Math.abs(angle) > STRAIGHT ? angle : undefined
}
/** About three degrees: a scan's text layer that leans that little is read as straight. */
const STRAIGHT = 0.05
/** Upright or upside down: the glyph's box on the page is then its real box. */
const slanted = (angle: number) => Math.abs(Math.sin(2 * angle)) > 2 * STRAIGHT
const sameAngle = (a: number, b: number) => Math.abs(Math.sin((a - b) / 2)) < 0.005
function turnedPoints(points: readonly SearchPoint[], angle: number): SearchPoint[] {
  const cos = Math.cos(angle), sin = Math.sin(angle)
  return points.map(p => ({ x: p.x * cos + p.y * sin, y: p.y * cos - p.x * sin }))
}
function turned(points: readonly SearchPoint[], angle: number): PageTextRect {
  const there = turnedPoints(points, angle), xs = there.map(p => p.x), ys = there.map(p => p.y)
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}
/** The glyph's box as its line runs. */
const lineBox = (glyph: GlyphBox): PageTextRect => glyph.line ?? glyph
const sameTurn = (a: GlyphBox, b: GlyphBox) => a.line && b.line ? sameAngle(a.line.angle, b.line.angle) : !a.line && !b.line
function sameLine(one: GlyphBox, other: GlyphBox): boolean {
  const a = lineBox(one), b = lineBox(other)
  return sameTurn(one, other) && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2
}
const gap = (a: GlyphBox, b: GlyphBox) => lineBox(b).left - lineBox(a).right
const lineHeight = (glyph: GlyphBox) => lineBox(glyph).bottom - lineBox(glyph).top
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
    const height = lineHeight(glyph.box)
    const joins = previous && !glyph.space && !glyph.lineBreak && sameLine(previous.box, glyph.box) && Math.abs(gap(previous.box, glyph.box)) <= height * WORD_GAP
    if (joins) words[words.length - 1].glyphs.push(glyph)
    else words.push({ glyphs: [glyph], digit: false })
    if (DIGIT.test(glyph.char)) words[words.length - 1].digit = true
    previous = glyph
  }
  let id = -1
  words.forEach((word, index) => {
    const before = words[index - 1], first = word.glyphs[0]
    const last = before?.glyphs[before.glyphs.length - 1], height = lineHeight(first.box)
    const group = before && last && word.digit && before.digit && !first.lineBreak && !GROUP_END.test(last.char) && sameLine(last.box, first.box) &&
      gap(last.box, first.box) >= 0 && gap(last.box, first.box) <= height * GROUP_GAP
    if (!group) id++
    for (const glyph of word.glyphs) glyph.box.word = id
  })
  words.forEach((word, index) => {
    const next = words[index + 1], tail = word.glyphs.slice(-2)
    if (!next || tail.length < 2 || !sameTurn(tail[1].box, next.glyphs[0].box) || !HYPHEN.test(tail[1].char) || !LETTER.test(tail[0].char) || !SMALL_LETTER.test(next.glyphs[0].char)) return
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
    const angle = angleOf(fragment.quad)
    for (let i = 0; i < fragment.text.length;) {
      const char = String.fromCodePoint(fragment.text.codePointAt(i)!)
      // A character without width of its own (an accent over the letter before it) stands in its word, not between two.
      if (char === '\0' || /\s/u.test(char)) space = true
      else {
        const quad = fragmentRange(fragment, i, i + char.length), xs = quad.map(p => p.x), ys = quad.map(p => p.y)
        const box: GlyphBox = { left: Math.max(0, Math.min(...xs)), top: Math.max(0, Math.min(...ys)), right: Math.min(size.width, Math.max(...xs)), bottom: Math.min(size.height, Math.max(...ys)) }
        if ([box.left, box.top, box.right, box.bottom].every(Number.isFinite) && box.right > box.left && box.bottom > box.top) {
          box.char = char
          if (angle !== undefined) box.line = { ...turned(quad, angle), angle }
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
