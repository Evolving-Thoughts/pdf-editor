// Core module: page text as pdf.js reads it, turned into search geometry and into
// starting values for replacement text. Free of browser document APIs: the caller
// passes a text measurer (a canvas in the browser), so the export worker and Node
// tests use the same code.
import type { PageViewport } from 'pdfjs-dist'
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api'
import type { OverlayFont } from '../model'
import type { Redaction } from '../redactions'
import type { SearchFragment } from '../search'
import { standardFont } from '../textboxes'

/** Width of `text` in CSS pixels when drawn with the CSS font `font`. */
export type MeasureText = (font: string, text: string) => number

const isText = (item: TextContent['items'][number]): item is TextItem => 'str' in item

/** How far a text font reaches above and below its baseline, in font sizes. Symbol fonts (music notes) may claim
 * 1.3 both ways; a box that tall reaches lines away, and snapping a redaction over it would take those lines along. */
const MAX_ASCENT = 1.1, MAX_DESCENT = 0.35
/** pdf.js gives NaN for fonts it reads no metrics from (the standard fonts Courier and Times). */
const finite = (value: number | undefined) => Number.isFinite(value) ? value : undefined

/** The text pdf.js would give (its `normalizeUnicode`), and where one drawn glyph became several letters: a ligature. */
function normalized(raw: string, normalize: (text: string) => string): { text: string; ligatures: [number, number][] } {
  const text = normalize(raw), ligatures: [number, number][] = []
  let at = 0, joined = ''
  for (const char of raw) {
    const part = normalize(char)
    if ([...part].length > 1) ligatures.push([at, at + part.length])
    at += part.length; joined += part
  }
  // Characters that only normalize together: no claim about single glyphs.
  return joined === text ? { text, ligatures } : { text, ligatures: [] }
}

/** `normalize`: the content was read with `disableNormalization` (the glyphs as drawn); it gives the text for search, and
 *  the fragments remember which letters one glyph drew together. */
export function searchFragments(content: TextContent, viewport: PageViewport, measure?: MeasureText, normalize?: (text: string) => string): SearchFragment[] {
  return content.items.filter(isText).filter(item => item.str.length > 0).map(item => {
    const read = normalize ? normalized(item.str, normalize) : { text: item.str, ligatures: [] }
    item = { ...item, str: read.text }
    const [a, b, c, d, x, y] = item.transform
    const advance = Math.hypot(a, b) || 1
    const style = content.styles[item.fontName]
    const ascent = Math.min(MAX_ASCENT, finite(style?.ascent) ?? .8), descent = Math.max(-MAX_DESCENT, finite(style?.descent) ?? -.2)
    let advances: number[] | undefined
    // A fixed-pitch font (Courier) draws every glyph equally wide: that is exact, where a measuring font only estimates and
    // a boundary inside a word (initials, T39.12) could land a glyph off (Review A).
    if (style?.fontFamily === 'monospace' && item.str.length > 1) advances = Array.from({ length: item.str.length + 1 }, (_, i) => i / item.str.length)
    else if (measure && item.str.length) {
      const font = `${Math.hypot(c, d) || item.height || 12}px ${style?.fontFamily ?? 'sans-serif'}`
      const width = measure(font, item.str)
      if (width > 0) advances = Array.from({ length: item.str.length + 1 }, (_, i) => measure(font, item.str.slice(0, i)) / width)
    }
    const corners = [[x + c * ascent, y + d * ascent], [x + a / advance * item.width + c * ascent, y + b / advance * item.width + d * ascent],
      [x + a / advance * item.width + c * descent, y + b / advance * item.width + d * descent], [x + c * descent, y + d * descent]]
    const size = Math.hypot(c, d) * viewport.scale
    const baseline = ascent - descent > 0 ? ascent / (ascent - descent) : undefined
    return { text: item.str, breakAfter: item.hasEOL, advances, ...(read.ligatures.length ? { ligatures: read.ligatures } : {}), ...(size > 0 ? { size } : {}), ...(style?.fontFamily ? { font: standardFont(style.fontFamily) } : {}), ...(baseline !== undefined ? { baseline } : {}), quad: corners.map(([px, py]) => { const [qx, qy] = viewport.convertToViewportPoint(px, py); return { x: qx, y: qy } }) }
  })
}

export interface Replacement { markId: string; x: number; y: number; fontSize: number; font: OverlayFont; rotation: number }

/** Where an empty replacement textbox starts in a white area: on the first text line it covers, in a matching family and size. */
export function replacementsFor(content: TextContent, view: PageViewport, userUnit: number, marks: readonly Redaction[]): Replacement[] {
  return marks.filter(mark => mark.fill === 'white').map(mark => {
    let suggestion: Replacement = { markId: mark.id, x: mark.x, y: mark.y + Math.max(2, mark.height * .2), fontSize: Math.min(14, mark.height * .75), font: 'helvetica', rotation: 0 }
    for (const item of content.items) {
      if (!isText(item) || !item.str.trim()) continue
      const [a, b, c, d, x, y] = item.transform, size = Math.hypot(a, b) || 1, height = Math.hypot(c, d) || item.height
      const corners = [[x, y], [x + a / size * item.width, y + b / size * item.width], [x + c, y + d], [x + a / size * item.width + c, y + b / size * item.width + d]].map(([px, py]) => view.convertToViewportPoint(px, py))
      const left = Math.min(...corners.map(p => p[0])), right = Math.max(...corners.map(p => p[0])), bottom = view.height - Math.max(...corners.map(p => p[1])), top = view.height - Math.min(...corners.map(p => p[1]))
      if (right <= mark.x || left >= mark.x + mark.width || top <= mark.y || bottom >= mark.y + mark.height) continue
      const baseline = view.convertToViewportPoint(x, y), end = view.convertToViewportPoint(x + a, y + b), rotation = Math.atan2(end[1] - baseline[1], end[0] - baseline[0]) * 180 / Math.PI, family = content.styles[item.fontName]?.fontFamily ?? ''
      suggestion = { markId: mark.id, x: Math.max(mark.x, Math.min(mark.x + mark.width - 2, baseline[0])), y: Math.max(mark.y, Math.min(mark.y + mark.height - 2, view.height - baseline[1])), fontSize: Math.max(4, Math.min(200, height * userUnit)), rotation, font: standardFont(family) }
      break
    }
    return suggestion
  })
}
