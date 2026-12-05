// Which text a redaction area covers, glyph by glyph, and the area that covers every line it
// touches in full. Framework-free (ADR-004); the caller dispatches changed marks as one command.
import type { Redaction } from './redactions'
import { fragmentRange, visibleFragments, type SearchFragment } from './search'

/** A drawn character's box, or an area, in displayed page points with the origin at the top left (like search geometry). */
export interface GlyphBox { left: number; top: number; right: number; bottom: number }

/** How much of a glyph, or of the text under an area, is covered. */
export type Cover = 'full' | 'partial' | 'none'

export interface TextCoverage {
  /** `none`: no glyph touched; `partial`: at least one glyph cut; `full`: every touched glyph covered whole. */
  cover: Cover
  full: number
  partial: number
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

export function textCoverage(area: GlyphBox, glyphs: readonly GlyphBox[]): TextCoverage {
  let full = 0, partial = 0
  for (const glyph of glyphs) {
    const cover = glyphCover(area, glyph)
    if (cover === 'full') full++
    else if (cover === 'partial') partial++
  }
  return { cover: partial ? 'partial' : full ? 'full' : 'none', full, partial }
}

/** Grows the area over every glyph it cuts until it cuts none: touched lines in full height, no glyph cut at either end. */
export function snapToText(area: GlyphBox, glyphs: readonly GlyphBox[]): GlyphBox {
  let snapped = { ...area }
  for (let grown = true; grown;) {
    grown = false
    for (const glyph of glyphs) {
      if (glyphCover(snapped, glyph) !== 'partial') continue
      snapped = { left: Math.min(snapped.left, glyph.left), top: Math.min(snapped.top, glyph.top), right: Math.max(snapped.right, glyph.right), bottom: Math.max(snapped.bottom, glyph.bottom) }
      grown = true
    }
  }
  return snapped
}

/** One box per drawn character of the page text; spaces and characters outside the page or a crop are left out. */
export function pageGlyphs(fragments: readonly SearchFragment[], size: PageText['size']): GlyphBox[] {
  const glyphs: GlyphBox[] = []
  for (const fragment of visibleFragments([...fragments], size)) {
    for (let i = 0; i < fragment.text.length;) {
      const char = String.fromCodePoint(fragment.text.codePointAt(i)!)
      if (char !== '\0' && !/\s/u.test(char)) {
        const quad = fragmentRange(fragment, i, i + char.length), xs = quad.map(p => p.x), ys = quad.map(p => p.y)
        const box = { left: Math.max(0, Math.min(...xs)), top: Math.max(0, Math.min(...ys)), right: Math.min(size.width, Math.max(...xs)), bottom: Math.min(size.height, Math.max(...ys)) }
        if ([box.left, box.top, box.right, box.bottom].every(Number.isFinite) && box.right > box.left && box.bottom > box.top) glyphs.push(box)
      }
      i += char.length
    }
  }
  return glyphs
}

/** A pending mark (origin at the bottom) as an area with the origin at the top. */
export const markArea = (mark: Pick<Redaction, 'x' | 'y' | 'width' | 'height'>, pageHeight: number): GlyphBox =>
  ({ left: mark.x, right: mark.x + mark.width, top: pageHeight - mark.y - mark.height, bottom: pageHeight - mark.y })

export const markCover = (mark: Redaction, glyphs: readonly GlyphBox[], pageHeight: number): Cover => textCoverage(markArea(mark, pageHeight), glyphs).cover

/** The mark grown over the lines it cuts, on the page; a mark without text stays as it is. */
export function snapMark<T extends Pick<Redaction, 'x' | 'y' | 'width' | 'height'>>(mark: T, glyphs: readonly GlyphBox[], size: PageText['size']): T {
  const area = snapToText(markArea(mark, size.height), glyphs)
  const left = Math.max(0, area.left), right = Math.min(size.width, area.right), top = Math.max(0, area.top), bottom = Math.min(size.height, area.bottom)
  if (left === mark.x && right === mark.x + mark.width && top === size.height - mark.y - mark.height && bottom === size.height - mark.y) return mark
  return { ...mark, x: left, y: size.height - bottom, width: right - left, height: bottom - top }
}

/** „Zeile ganz abdecken“: every mark that cuts text covers its lines in full; the others stay. */
export function coverLines(marks: readonly Redaction[], text: ReadonlyMap<string, PageText>): Redaction[] {
  return marks.map(mark => {
    const page = text.get(mark.pageId)
    return page && markCover(mark, page.glyphs, page.size.height) === 'partial' ? snapMark(mark, page.glyphs, page.size) : mark
  })
}
