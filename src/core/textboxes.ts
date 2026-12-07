// Textbox rules shared by the views: creation style, rotation and copy/paste. Framework-free.
import type { Bounds } from './images/geometry'
import { createId, type OverlayFont, type StrokePoint, type Textbox } from './model'
import type { GlyphBox } from './textCover'

/** The settings a new textbox takes over from the last one edited in the same document. */
export type TextStyle = Pick<Textbox, 'font' | 'fontSize' | 'bold' | 'italic' | 'underline'>

export const DEFAULT_TEXT_STYLE: TextStyle = { font: 'helvetica', fontSize: 14, bold: false, italic: false, underline: false }

/** Where a new textbox's size comes from: the text around it, until a size is chosen by hand in this document. */
export type TextSizeSource = 'surrounding' | 'chosen'

/** Fine print is raised to a readable size; above `max` the text is a headline, not what one fills in. Reach in line heights. */
export const SURROUNDING_SIZE = { min: 6, max: 36, above: 1.5, beside: 20 } as const

/**
 * The font size of the text a click lands on or beside, in half points (origin at the top): a line at the click's
 * height first, however far to the side, e.g. the label before a blank; else the nearest line just above or below.
 * Null far from text, for glyphs without a known size, and for headline sizes.
 */
export function surroundingFontSize(glyphs: readonly GlyphBox[], point: { x: number; y: number }): number | null {
  let best: { dy: number; dx: number; size: number } | null = null
  for (const glyph of glyphs) {
    if (!glyph.size) continue
    const height = glyph.bottom - glyph.top
    const dx = Math.max(glyph.left - point.x, 0, point.x - glyph.right), dy = Math.max(glyph.top - point.y, 0, point.y - glyph.bottom)
    if (dy > height * SURROUNDING_SIZE.above || dx > height * SURROUNDING_SIZE.beside) continue
    if (!best || dy < best.dy || (dy === best.dy && dx < best.dx)) best = { dy, dx, size: glyph.size }
  }
  if (!best || best.size > SURROUNDING_SIZE.max) return null
  return Math.max(SURROUNDING_SIZE.min, Math.round(best.size * 2) / 2)
}

/** PDF.js's default ascent over ascent and descent (.8 and −.2): where the baseline lies when the PDF does not say. */
const DEFAULT_BASELINE = 0.8

/**
 * The baseline (origin at the top) of the line a click lands on or beside at the same height, e.g. the label before a
 * blank: a new textbox sits on it instead of on the click (T26.13). Null above or below every line and far to the side.
 */
export function lineBaseline(glyphs: readonly GlyphBox[], point: { x: number; y: number }): number | null {
  let best: { dx: number; baseline: number } | null = null
  for (const glyph of glyphs) {
    const height = glyph.bottom - glyph.top
    if (point.y < glyph.top || point.y > glyph.bottom) continue
    const dx = Math.max(glyph.left - point.x, 0, point.x - glyph.right)
    if (dx > height * SURROUNDING_SIZE.beside || (best && dx >= best.dx)) continue
    best = { dx, baseline: glyph.baseline ?? glyph.top + height * DEFAULT_BASELINE }
  }
  return best?.baseline ?? null
}

/** The style a new textbox starts with: the last one's, with the surrounding size unless a size was chosen by hand. */
export function newTextStyle(style: TextStyle, source: TextSizeSource, surrounding: number | null): TextStyle {
  return source === 'surrounding' && surrounding !== null ? { ...style, fontSize: surrounding } : style
}

/** Symbol boxes use their own font and do not change the text style. */
export function textStyleOf(box: Textbox): TextStyle | null {
  if (box.font === 'zapfdingbats') return null
  const { font, fontSize, bold, italic, underline } = box
  return { font, fontSize, bold, italic, underline }
}

export function createTextbox(pageId: string, point: StrokePoint, style: TextStyle, id = createId()): Textbox {
  return { id, pageId, x: point.x, y: point.y, text: '', ...style }
}

export function createSymbolBox(pageId: string, point: StrokePoint, symbol: string, fontSize = DEFAULT_TEXT_STYLE.fontSize, id = createId()): Textbox {
  const font: OverlayFont = 'zapfdingbats'
  return { id, pageId, x: point.x, y: point.y, text: symbol, font, fontSize, bold: false, italic: false, underline: false }
}

const normalize = (angle: number) => ((angle % 360) + 360) % 360

/** Clockwise degrees around the baseline origin; Shift snaps to 15° steps. */
export function rotateTextbox(angle: number, snap = false): number {
  if (!Number.isFinite(angle)) return 0
  const rotation = normalize(snap ? Math.round(angle / 15) * 15 : angle)
  return Math.round(rotation * 10) / 10 % 360
}

/** Offset of a pasted copy, so it never hides exactly behind its original. */
export const PASTE_OFFSET = 12

/**
 * A pasted copy of a box: new id, shifted down-right and kept on the page.
 * It is plain text again: page-label links and crop clips stay with the original.
 */
export function pastedTextbox(box: Textbox, page: Bounds, pageId = box.pageId, offset = PASTE_OFFSET, id = createId()): Textbox {
  const copy: Textbox = { ...box, id, pageId }
  delete copy.label
  delete copy.labelGroup
  delete copy.clips
  copy.x = Math.max(0, Math.min(page.width, box.x + offset))
  copy.y = Math.max(0, Math.min(page.height, box.y - offset))
  return copy
}
