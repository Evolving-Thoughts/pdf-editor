// T39.12, Review A: the check after „Anfangsbuchstaben stehen lassen“ was applied. The boundary after the initial is only
// estimated from the page text, while the redaction removes by the glyphs as the file draws them; where they disagree, a
// letter after the initial could stay readable without lying under any area. So each such word is read again in the
// finished page, and a word that shows more than its initials is redacted whole. Framework-free (ADR-004).
import { createId } from './model'
import type { Redaction } from './redactions'
import { keptGlyphs, wordUnits } from './initials'
import { glyphCover, markArea, type GlyphBox } from './textCover'
import { INITIALS_PADDING } from './textRedaction'

/** How far a glyph's middle may lie outside the word's span and still count as part of it, in points. */
const SLACK = 1

const sameLine = (a: GlyphBox, b: GlyphBox) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2
const box = (glyphs: readonly GlyphBox[]): GlyphBox => ({
  left: Math.min(...glyphs.map(g => g.left)), right: Math.max(...glyphs.map(g => g.right)),
  top: Math.min(...glyphs.map(g => g.top)), bottom: Math.max(...glyphs.map(g => g.bottom)),
})
/** A word's pieces: one per line (a word divided at a line end has two). */
const pieces = (unit: readonly GlyphBox[]) => [...new Set(unit.map(glyph => glyph.word))].map(word => unit.filter(glyph => glyph.word === word))

/**
 * The words an initials area was meant for (`before`: the page before removal) that show more than their initials in the
 * finished page (`after`): a readable glyph on the word's line within its span that is not one of its initials.
 */
export function initialsLeaks(before: readonly GlyphBox[], after: readonly GlyphBox[], areas: readonly GlyphBox[]): GlyphBox[][] {
  if (!areas.length) return []
  return wordUnits(before).filter(unit => {
    const kept = keptGlyphs(unit)
    if (!unit.some((glyph, index) => !kept?.[index] && areas.some(area => glyphCover(area, glyph) !== 'none'))) return false
    return pieces(unit).some(piece => {
      const span = box(piece), allowed = piece.filter(glyph => kept?.[unit.indexOf(glyph)]).map(glyph => glyph.char)
      const shown = after.filter(glyph => {
        const middle = (glyph.left + glyph.right) / 2
        return sameLine(glyph, span) && middle >= span.left - SLACK && middle <= span.right + SLACK
      })
      for (const glyph of shown) {
        const at = allowed.indexOf(glyph.char)
        if (at < 0) return true
        allowed.splice(at, 1)
      }
      return false
    })
  })
}

/** The marks again with the leaking words redacted whole: their initials areas give way to one area per line of the word. */
export function widenLeaks(marks: readonly Redaction[], leaks: readonly { pageId: string; height: number; units: readonly GlyphBox[][] }[]): Redaction[] {
  const next = [...marks]
  for (const { pageId, height, units } of leaks) {
    for (const unit of units) {
      for (let i = next.length - 1; i >= 0; i--) {
        const mark = next[i]
        if (mark.pageId === pageId && mark.keep === 'initials' && unit.some(glyph => glyphCover(markArea(mark, height), glyph) !== 'none')) next.splice(i, 1)
      }
      const fill = marks.find(mark => mark.pageId === pageId && mark.keep === 'initials')?.fill ?? 'black'
      for (const piece of pieces(unit)) {
        const span = box(piece), size = span.bottom - span.top, along = INITIALS_PADDING.along(size), across = INITIALS_PADDING.across(size)
        const top = span.top - across, bottom = span.bottom + across
        next.push({ id: createId(), pageId, x: span.left - along, y: height - bottom, width: span.right - span.left + 2 * along, height: bottom - top, fill, origin: 'text' })
      }
    }
  }
  return next
}
