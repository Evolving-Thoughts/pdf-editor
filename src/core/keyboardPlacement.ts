// Placing a new object without a pointer: which tools can set by Enter, and where a textbox lands (T28.1). What each tool
// makes is placing.ts (Setzen, T33.2). Framework-free (ADR-004).
import type { Bounds } from './images/geometry'
import type { ShapeKind, StrokePoint } from './model'
import { fragmentRange, type SearchFragment } from './search'
import type { GlyphBox } from './textCover'
import { lineBaseline } from './textboxes'
import { msg, type Msg } from '../i18n'

/** A signature is set from the pad, not by its tool (see `placeSignature`). */
type PlaceableTool = 'text' | 'comment' | 'symbol' | 'redact' | 'field' | Exclude<ShapeKind, 'signature'>

const PLACEABLE = new Set<string>(['text', 'comment', 'symbol', 'redact', 'field', 'rect', 'ellipse', 'line', 'arrow', 'marker'])
export const isPlaceableTool = (tool: string): tool is PlaceableTool => PLACEABLE.has(tool)

/** A run of underscores or dots that asks to be filled in („Name: ________“, „Ort ........“). */
const FILL_RUN = /_{3,}|[.…]{4,}/gu
/** PDF.js's default ascent over ascent and descent, where a fragment does not say where its baseline lies. */
const DEFAULT_BASELINE = 0.8
/** Gap between a selected text and the textbox set after it, in points. */
const AFTER_SELECTION = 4
/** A textbox set after a selection at the right edge keeps this much of the page, in points. */
const KEEP_ON_PAGE = 20

/** The fill lines of a page's text, as boxes with their baseline (page points, origin top left). */
export function fillLines(fragments: readonly SearchFragment[]): GlyphBox[] {
  return fragments.flatMap(fragment => [...fragment.text.matchAll(FILL_RUN)].map(match => {
    const quad = fragmentRange(fragment, match.index, match.index + match[0].length), xs = quad.map(p => p.x), ys = quad.map(p => p.y)
    const top = Math.min(...ys), bottom = Math.max(...ys)
    return { left: Math.min(...xs), top, right: Math.max(...xs), bottom, baseline: top + (bottom - top) * (fragment.baseline ?? DEFAULT_BASELINE) }
  }))
}

/** The lines Enter may set a textbox on: the fill lines of the text, and the lines drawn to write on unless the page has its own
 *  form fields: those sit on its drawn lines, as the form field suggestions also assume. */
export function placementLines(text: readonly GlyphBox[], drawn: readonly GlyphBox[], nativeFields: boolean): GlyphBox[] {
  return nativeFields ? [...text] : [...text, ...drawn]
}

type TextSpotKind = 'selection' | 'line' | 'middle'
interface TextSpot { at: TextSpotKind; point: StrokePoint }

interface TextSpotInput {
  /** The middle of what is visible of the page, in PDF points (y upwards). */
  middle: StrokePoint
  pageSize: Bounds
  /** The visible part of the page, in page points with the origin at the top left. */
  view: GlyphBox
  glyphs: readonly GlyphBox[]
  lines: readonly GlyphBox[]
  /** The end of a text selected on this page (its last line), origin top left. */
  selection: GlyphBox | null
}

const overlaps = (a: GlyphBox, b: GlyphBox) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const inside = (x: number, y: number, box: GlyphBox) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
const distance = (x: number, y: number, box: GlyphBox) => Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom))

/** Where Enter sets a textbox (T28.1): right after a selected text in sight, else at the start of the fill line in sight
 * nearest the middle, else the middle of what is visible. */
export function textSpot({ middle, pageSize, view, glyphs, lines, selection }: TextSpotInput): TextSpot {
  if (selection && overlaps(selection, view)) {
    const height = selection.bottom - selection.top
    const baseline = lineBaseline(glyphs, { x: selection.right - height / 4, y: (selection.top + selection.bottom) / 2 }) ?? selection.top + height * DEFAULT_BASELINE
    return { at: 'selection', point: { x: Math.min(selection.right + AFTER_SELECTION, pageSize.width - KEEP_ON_PAGE), y: pageSize.height - baseline } }
  }
  const fromTop = pageSize.height - middle.y
  const line = lines.filter(candidate => inside(candidate.left, candidate.baseline ?? candidate.bottom, view))
    .reduce<GlyphBox | null>((best, candidate) => !best || distance(middle.x, fromTop, candidate) < distance(middle.x, fromTop, best) ? candidate : best, null)
  if (line) return { at: 'line', point: { x: line.left + 1, y: pageSize.height - (line.baseline ?? line.bottom) } }
  return { at: 'middle', point: middle }
}

/** What the screen reader hears after Enter set a textbox: where it stands. */
export function textSpotNotice(at: TextSpotKind, pageNumber: number): Msg {
  return msg(`objects.textSpot.${at}`, pageNumber)
}
