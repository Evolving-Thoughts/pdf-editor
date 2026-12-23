// T39.12 „Anfangsbuchstaben stehen lassen“: which glyphs of a word stay (the first letter of each part of a name, what
// stands before it, and the hyphen between parts: „M“ in „Mustermann“, „M-L“ in „Müller-Lüdenscheidt“), and the areas
// that cover the rest of the word, beginning at the boundary after the letter that stays. Framework-free (ADR-004).
import { HYPHEN } from './search'
import type { GlyphBox } from './textCover'

/** How a word found by search, a name or a text selection is redacted: whole, or all but its initials. */
export type WordKeep = 'whole' | 'initials'

const WORD_CHAR = /[\p{L}\p{N}]/u
/** Estimation noise between glyph boxes of one line, in points. */
const TOLERANCE = 0.25
/**
 * How far an area stays off the letter that stands, in points. The page text only estimates where one glyph ends and the
 * next begins; the redaction removes every glyph its area touches, so an area that reached the letter by a hair took it
 * too. This small step into the next glyph's box lies in that glyph's side bearing, where it draws no ink, and stays
 * within the cut tolerance (`textCover`), so the next glyph still counts as covered whole and is removed whole.
 */
export const CLEARANCE = 0.2

/** The glyphs of each word, a word divided at a line end as one, in reading order. */
export function wordUnits(glyphs: readonly GlyphBox[]): GlyphBox[][] {
  const units = new Map<number, GlyphBox[]>(), order: GlyphBox[][] = []
  for (const glyph of glyphs) {
    const key = glyph.joins ?? glyph.word
    if (key === undefined) { order.push([glyph]); continue }
    let unit = units.get(key)
    if (!unit) { unit = []; units.set(key, unit); order.push(unit) }
    unit.push(glyph)
  }
  return order
}

/** Per glyph of one word, whether it stays: up to and including the first letter or digit of the word and of every part after
 *  a hyphen inside it, and those hyphens. A hyphen at a line end divides no name. Null when a character is not known, or when a
 *  letter that would stay is a ligature of several: the word is then covered whole. */
export function keptGlyphs(unit: readonly GlyphBox[]): boolean[] | null {
  if (unit.some(glyph => glyph.char === undefined)) return null
  const kept: boolean[] = []
  let seeking = true, whole = false
  unit.forEach((glyph, index) => {
    const char = glyph.char!, pieceEnd = index === unit.length - 1 || unit[index + 1].word !== glyph.word
    if (seeking) { kept.push(true); if (WORD_CHAR.test(char)) { seeking = false; if (letters(char) > 1 || glyph.ligature) whole = true } return }
    if (HYPHEN.test(char) && !pieceEnd) { kept.push(true); seeking = true; return }
    kept.push(false)
  })
  return whole ? null : kept
}
/** How many letters one character shows: a ligature („ﬁ“, „ﬃ“) is several (Gemini review 8). */
const letters = (char: string) => [...char.normalize('NFKD')].filter(part => WORD_CHAR.test(part)).length

/** Every glyph of the page that stays when its word keeps its initials. */
export function initialGlyphs(glyphs: readonly GlyphBox[]): Set<GlyphBox> {
  const set = new Set<GlyphBox>()
  for (const unit of wordUnits(glyphs)) keptGlyphs(unit)?.forEach((kept, index) => { if (kept) set.add(unit[index]) })
  return set
}

const sameLine = (a: GlyphBox, b: GlyphBox) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2

/** Padding around the covered glyphs as the text areas have it: along the line at the word's end, across the line. */
interface InitialsPadding { along: (height: number) => number; across: (height: number) => number }

/**
 * The areas that cover one word but its initials, in the glyphs' coordinates (top-left origin). An area begins at the
 * boundary between the letter that stays and the next glyph (the middle of a gap between them), `CLEARANCE` into the next
 * glyph, and ends the same way before a hyphen that stays, else at the word's end with the usual padding. Null when the word does not run left
 * to right on its lines (a rotated page, right-to-left text) or a character is unknown: it is then covered whole.
 */
export function initialsAreas(unit: readonly GlyphBox[], padding: InitialsPadding): GlyphBox[] | null {
  const kept = keptGlyphs(unit)
  if (!kept || unit.some(glyph => glyph.line)) return null
  for (let i = 1; i < unit.length; i++) {
    const before = unit[i - 1], glyph = unit[i]
    if (before.word === glyph.word && (!sameLine(before, glyph) || glyph.left < before.left - TOLERANCE)) return null
  }
  const areas: GlyphBox[] = []
  for (let i = 0; i < unit.length;) {
    if (kept[i]) { i++; continue }
    let end = i
    while (end + 1 < unit.length && !kept[end + 1] && unit[end + 1].word === unit[i].word) end++
    const run = unit.slice(i, end + 1), piece = unit.filter(glyph => glyph.word === unit[i].word)
    const top = Math.min(...piece.map(glyph => glyph.top)), bottom = Math.max(...piece.map(glyph => glyph.bottom)), height = bottom - top
    const before = i > 0 && unit[i - 1].word === unit[i].word ? unit[i - 1] : null
    const after = end + 1 < unit.length && unit[end + 1].word === unit[i].word ? unit[end + 1] : null
    const first = run[0], last = run[run.length - 1]
    const left = before ? (before.right + first.left) / 2 + CLEARANCE : first.left - padding.along(height)
    const right = after ? (last.right + after.left) / 2 - CLEARANCE : last.right + padding.along(height)
    if (!(right > left)) return null
    areas.push({ left, right, top: top - padding.across(height), bottom: bottom + padding.across(height) })
    i = end + 1
  }
  return areas
}
