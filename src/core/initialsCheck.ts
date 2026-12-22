// T39.12, Review A: the check after „Anfangsbuchstaben stehen lassen“ was applied. The boundary after the initial is only
// estimated from the page text, while the redaction removes by the glyphs as the file draws them; where they disagree, a
// letter after the initial could stay readable without lying under any area. So each such word is read again in the
// finished page, and a word that shows more than its initials is redacted whole. Framework-free (ADR-004).
import { MessageError, msg } from '../i18n'
import { createId } from './model'
import type { Redaction } from './redactions'
import { keptGlyphs, wordUnits } from './initials'
import { glyphCover, markArea, type CoverArea, type GlyphBox } from './textCover'
import { INITIALS_PADDING, onPage } from './textRedaction'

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
export function initialsLeaks(before: readonly GlyphBox[], after: readonly GlyphBox[], areas: readonly CoverArea[]): GlyphBox[][] {
  if (!areas.length) return []
  return wordUnits(before).filter(unit => {
    const kept = keptGlyphs(unit)
    if (!unit.some((glyph, index) => !kept?.[index] && areas.some(area => glyphCover(area, glyph) !== 'none'))) return false
    return pieces(unit).some(piece => {
      const span = box(piece), allowed = piece.filter(glyph => kept?.[unit.indexOf(glyph)])
      const middle = (glyph: GlyphBox) => (glyph.left + glyph.right) / 2
      const shown = after.filter(glyph => sameLine(glyph, span) && middle(glyph) >= span.left - SLACK && middle(glyph) <= span.right + SLACK)
      // Each glyph shown must be an initial at its own place: the same letter further on in the word is a leak („ANNA“).
      for (const glyph of shown) {
        const at = allowed.findIndex(initial => initial.char === glyph.char && Math.abs(middle(initial) - middle(glyph)) <= SLACK)
        if (at < 0) return true
        allowed.splice(at, 1)
      }
      return false
    })
  })
}

/**
 * The marks again with the leaking words redacted whole. Only ever more area (Review Codex r2 1): an initials area a word
 * touches stays as it was drawn but keeps no initials any more, and one area per line of the word comes with it, clipped to
 * the page like every text area (r2 5).
 */
export function widenLeaks(marks: readonly Redaction[], leaks: readonly { pageId: string; size: { width: number; height: number }; units: readonly GlyphBox[][] }[]): Redaction[] {
  const next = [...marks]
  for (const { pageId, size, units } of leaks) {
    const initials = marks.filter(mark => mark.pageId === pageId && mark.keep === 'initials')
    for (const unit of units) {
      // The fill of the area this word had (Gemini review 9): black and white areas must not overlap.
      const touches = (mark: Redaction) => unit.some(glyph => glyphCover(markArea(mark, size.height), glyph) !== 'none')
      // A word under a black and a white area has no one fill to cover it with (Codex r4 5): said here, not as an overlap.
      if (new Set(initials.filter(touches).map(mark => mark.fill)).size > 1) throw new MessageError(msg('export.initialsMixedFill'))
      const fill = (initials.find(touches) ?? initials[0])?.fill ?? 'black'
      for (const [index, mark] of next.entries()) {
        if (mark.pageId === pageId && mark.keep === 'initials' && unit.some(glyph => glyphCover(markArea(mark, size.height), glyph) !== 'none')) next[index] = whole(mark)
      }
      for (const piece of pieces(unit)) {
        const span = box(piece), height = span.bottom - span.top, along = INITIALS_PADDING.along(height), across = INITIALS_PADDING.across(height)
        // Up to the lines around the word as far as the area shown did, with its margin for pixels.
        const shown = initials.find(mark => mark.margin && piece.some(glyph => glyphCover(markArea(mark, size.height), glyph) !== 'none'))
        const lines = shown ? markArea(shown, size.height) : { top: span.top - across, bottom: span.bottom + across }
        const placed = onPage({ left: span.left - along, top: lines.top, right: span.right + along, bottom: lines.bottom }, size)
        if (placed) next.push({ id: createId(), pageId, x: placed.left, y: size.height - placed.bottom, width: placed.right - placed.left, height: placed.bottom - placed.top, fill, origin: 'text', ...(shown ? { margin: shown.margin } : {}), ...(initials.some(mark => mark.adjusted) ? { adjusted: true } : {}) })
      }
    }
  }
  return next
}

/** The same area, no longer leaving initials standing. */
export function whole(mark: Redaction): Redaction {
  const { keep, ...rest } = mark
  void keep
  return rest
}
