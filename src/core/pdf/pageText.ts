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
import type { ItemPlaces } from './glyphPlaces'

/** Width of `text` in CSS pixels when drawn with the CSS font `font`. */
type MeasureText = (font: string, text: string) => number

const isText = (item: TextContent['items'][number]): item is TextItem => 'str' in item

/** How far a text font reaches above and below its baseline, in font sizes. Symbol fonts (music notes) may claim
 * 1.3 both ways; a box that tall reaches lines away, and snapping a redaction over it would take those lines along. */
const MAX_ASCENT = 1.1, MAX_DESCENT = 0.35
/** pdf.js gives NaN for fonts it reads no metrics from (the standard fonts Courier and Times). */
const finite = (value: number | undefined) => Number.isFinite(value) ? value : undefined

/** Latin ligatures (ﬀ ﬁ ﬂ ﬃ ﬄ ﬅ ﬆ): one drawn glyph, several letters. */
const LATIN_LIGATURE = /[\uFB00-\uFB06]/u

/** The page as drawn (read with `disableNormalization`) next to the text as pdf.js gives it, and how to normalize. `places`: where
 *  each character of each item really starts (glyphPlaces), as far as known. */
interface DrawnText { content: TextContent; normalize: (text: string) => string; places?: readonly (ItemPlaces | undefined)[] }

/** Where in `text` (pdf.js's normalized text, the authority for search and the check) one glyph drew a Latin ligature.
 *  Taken over only where the drawn item normalizes to exactly that text, so order and offsets agree (Codex r5 1: right to
 *  left text is reordered before normalizing); otherwise a ligature in the item claims the whole item. */
function ligaturesOf(text: string, raw: string | undefined, normalize: (text: string) => string): [number, number][] {
  if (raw === undefined || !LATIN_LIGATURE.test(raw)) return []
  if (normalize(raw) !== text) return [[0, text.length]]
  const ligatures: [number, number][] = []
  let at = 0, joined = ''
  for (const char of raw) {
    const part = normalize(char)
    if (LATIN_LIGATURE.test(char)) ligatures.push([at, at + part.length])
    at += part.length; joined += part
  }
  return joined === text ? ligatures : [[0, text.length]]
}

/** `content`: as pdf.js gives it by default (normalized, like the text layer). `drawn`: the same page read without
 *  normalization; only says which letters one glyph drew together (Codex r4 3). */
export function searchFragments(content: TextContent, viewport: PageViewport, measure?: MeasureText, drawn?: DrawnText): SearchFragment[] {
  const aligned = drawn && drawn.content.items.length === content.items.length
  const drawnAnywhere = drawn && drawn.content.items.some(item => isText(item) && LATIN_LIGATURE.test(item.str))
  return content.items.map((item, index) => ({ item, index })).filter((entry): entry is { item: TextItem; index: number } => isText(entry.item) && entry.item.str.length > 0).map(({ item, index }) => {
    const rawItem = aligned ? drawn.content.items[index] : undefined
    const ligatures = !drawn ? [] : aligned ? ligaturesOf(item.str, rawItem && isText(rawItem) ? rawItem.str : undefined, drawn.normalize)
      : drawnAnywhere ? [[0, item.str.length] as [number, number]] : []
    const read = { ligatures }
    const [a, b, c, d] = item.transform, places = drawn?.places?.[index]
    const style = content.styles[item.fontName], down = !!style?.vertical
    const { x, y, width: itemWidth } = places ?? { x: item.transform[4], y: item.transform[5], width: down ? item.height : item.width }
    const advance = Math.hypot(a, b) || 1
    const ascent = places?.flipped ? 1 : Math.min(MAX_ASCENT, finite(style?.ascent) ?? .8), descent = places?.flipped ? -1 : Math.max(-MAX_DESCENT, finite(style?.descent) ?? -.2)
    let advances: number[] | undefined
    // A fixed-pitch font (Courier) draws every glyph equally wide: that is exact, where a measuring font only estimates and
    // a boundary inside a word (initials, T39.12) could land a glyph off (Review A).
    if (places?.starts) advances = places.starts
    else if ((down || style?.fontFamily === 'monospace') && item.str.length > 1) advances = Array.from({ length: item.str.length + 1 }, (_, i) => i / item.str.length)
    else if (measure && item.str.length) {
      const font = `${Math.hypot(c, d) || item.height || 12}px ${style?.fontFamily ?? 'sans-serif'}`
      const width = measure(font, item.str)
      if (width > 0) advances = Array.from({ length: item.str.length + 1 }, (_, i) => measure(font, item.str.slice(0, i)) / width)
    }
    // Characters written one below the other: the line runs down from the item's origin, which is the middle of its first character
    // unless the font sets it elsewhere.
    const [left, right] = places?.sides ?? [-.5, .5], tall = Math.hypot(c, d) || 1, [dx, dy] = [-c / tall * itemWidth, -d / tall * itemWidth]
    const corners = down ? [[x + a * right, y + b * right], [x + a * right + dx, y + b * right + dy], [x + a * left + dx, y + b * left + dy], [x + a * left, y + b * left]] : [[x + c * ascent, y + d * ascent], [x + a / advance * itemWidth + c * ascent, y + b / advance * itemWidth + d * ascent],
      [x + a / advance * itemWidth + c * descent, y + b / advance * itemWidth + d * descent], [x + c * descent, y + d * descent]]
    const size = Math.hypot(c, d) * viewport.scale
    const baseline = !down && ascent - descent > 0 ? ascent / (ascent - descent) : undefined
    return { text: item.str, ...(places?.unsure ? { unplaced: true } : {}), breakAfter: item.hasEOL, advances, ...(places?.spans ? { spans: places.spans } : {}), ...(read.ligatures.length ? { ligatures: read.ligatures } : {}), ...(size > 0 ? { size } : {}), ...(style?.fontFamily ? { font: standardFont(style.fontFamily) } : {}), ...(baseline !== undefined ? { baseline } : {}), quad: corners.map(([px, py]) => { const [qx, qy] = viewport.convertToViewportPoint(px, py); return { x: qx, y: qy } }) }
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
