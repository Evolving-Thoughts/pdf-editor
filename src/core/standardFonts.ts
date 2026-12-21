// The PDF standard fonts a textbox is written in, and how wide the export draws a line in them (AFM metrics from the same
// library that writes the export). Framework-free (ADR-004).
import { StandardFontEmbedder, StandardFonts } from 'pdf-lib'
import type { OverlayFont, Textbox } from './model'
import type { BundledFont } from './fonts'

// Bold/italic map to the matching PDF standard font; underline has no font variant and is drawn as a line below the text.
export const FONT_VARIANTS: Record<Exclude<OverlayFont, BundledFont>, { plain: StandardFonts; bold: StandardFonts; italic: StandardFonts; boldItalic: StandardFonts }> = {
  helvetica: { plain: StandardFonts.Helvetica, bold: StandardFonts.HelveticaBold, italic: StandardFonts.HelveticaOblique, boldItalic: StandardFonts.HelveticaBoldOblique },
  times: { plain: StandardFonts.TimesRoman, bold: StandardFonts.TimesRomanBold, italic: StandardFonts.TimesRomanItalic, boldItalic: StandardFonts.TimesRomanBoldItalic },
  courier: { plain: StandardFonts.Courier, bold: StandardFonts.CourierBold, italic: StandardFonts.CourierOblique, boldItalic: StandardFonts.CourierBoldOblique },
  // Symbols live in ZapfDingbats; it has no bold/italic variants.
  zapfdingbats: { plain: StandardFonts.ZapfDingbats, bold: StandardFonts.ZapfDingbats, italic: StandardFonts.ZapfDingbats, boldItalic: StandardFonts.ZapfDingbats },
}

/** The standard font of a textbox; null for a bundled font (it is embedded from its file). */
export function standardFontOf(box: Pick<Textbox, 'font' | 'bold' | 'italic'>): StandardFonts | null {
  const variants = (FONT_VARIANTS as Partial<Record<OverlayFont, (typeof FONT_VARIANTS)['helvetica']>>)[box.font]
  if (!variants) return null
  return box.bold && box.italic ? variants.boldItalic : box.bold ? variants.bold : box.italic ? variants.italic : variants.plain
}

type StandardName = Parameters<typeof StandardFontEmbedder.for>[0]
const metrics = new Map<StandardFonts, { advance: Map<string, number>; question: number; slant: number; embedder: StandardFontEmbedder }>()
function metricsOf(font: StandardFonts) {
  let found = metrics.get(font)
  if (!found) {
    const embedder = StandardFontEmbedder.for(font as unknown as StandardName)
    const one = (c: string) => { try { return embedder.widthOfTextAtSize(c, 1000) } catch { return undefined } }
    found = { advance: new Map(), question: one('?') ?? 0, slant: Math.tan(Math.abs(embedder.font.ItalicAngle) * Math.PI / 180), embedder }
    metrics.set(font, found)
  }
  return found
}

/** How far a line of a textbox in a standard font reaches (pt): its glyphs one after another as the export writes them, without
 *  kerning; a character the font cannot write as the '?' the export puts there (or at least as wide as the estimate, for the
 *  screen); a slanted font with its slant over a full em. Null for a bundled font. */
export function standardLineWidth(line: string, box: Pick<Textbox, 'font' | 'bold' | 'italic' | 'fontSize'>, fallback: (c: string) => number): number | null {
  const font = standardFontOf(box)
  if (font === null) return null
  const m = metricsOf(font)
  let total = 0
  for (const c of line) {
    let width = m.advance.get(c)
    if (width === undefined) {
      try { width = m.embedder.widthOfTextAtSize(c, 1000) } catch { width = -1 }
      m.advance.set(c, width)
    }
    total += width >= 0 ? width * box.fontSize / 1000 : Math.max(m.question * box.fontSize / 1000, fallback(c))
  }
  return total + (line.length ? m.slant * box.fontSize : 0)
}
