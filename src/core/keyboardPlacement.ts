// Placing a new object without a pointer: the active tool sets it around a point (the middle of what is
// visible of a page). Framework-free (ADR-004); the caller dispatches the result as one command (ADR-002).
import type { Bounds } from './images/geometry'
import type { Overlay, ShapeKind, StrokePoint } from './model'
import { COMMENT_PIN_SIZE, createComment } from './comments'
import { clearOfPins } from './commentPins'
import { createRedaction, type Redaction } from './redactions'
import { createShape, type ShapeStyle } from './shapes'
import { fragmentRange, type SearchFragment } from './search'
import type { GlyphBox } from './textCover'
import { createSymbolBox, createTextbox, lineBaseline, type TextStyle } from './textboxes'

/** A signature is set from the pad, not by its tool (see `placeSignature`). */
export type PlaceableTool = 'text' | 'comment' | 'symbol' | 'redact' | Exclude<ShapeKind, 'signature'>

const PLACEABLE = new Set<string>(['text', 'comment', 'symbol', 'redact', 'rect', 'ellipse', 'line', 'arrow', 'marker'])
export const isPlaceableTool = (tool: string): tool is PlaceableTool => PLACEABLE.has(tool)

export interface PlacementSettings {
  textStyle: TextStyle
  symbol: string
  shapeStyle: ShapeStyle
  markerStyle: ShapeStyle
  redactionFill: Redaction['fill']
  /** The comment pins already on the page: a new one moves aside instead of lying on one (T26.6). */
  pins?: readonly StrokePoint[]
}

export type Placement = { kind: 'overlay'; overlay: Overlay } | { kind: 'redaction'; mark: Redaction }

/** Starting sizes in page points, like a short drag. */
const SIZE: Record<Exclude<ShapeKind, 'signature'> | 'redact', { width: number; height: number }> = {
  rect: { width: 120, height: 80 },
  ellipse: { width: 120, height: 80 },
  line: { width: 120, height: 0 },
  arrow: { width: 120, height: 0 },
  marker: { width: 120, height: 0 },
  redact: { width: 160, height: 40 },
}

/** The corner points of a box of this size around the point, pushed fully onto the page. */
function span(point: StrokePoint, size: { width: number; height: number }, page: Bounds): [StrokePoint, StrokePoint] {
  const width = Math.min(size.width, page.width), height = Math.min(size.height, page.height)
  const x = Math.max(0, Math.min(page.width - width, point.x - width / 2))
  const y = Math.max(0, Math.min(page.height - height, point.y - height / 2))
  return [{ x, y }, { x: x + width, y: y + height }]
}

export function placeAt(tool: string, pageId: string, point: StrokePoint, page: Bounds, settings: PlacementSettings): Placement | null {
  if (!isPlaceableTool(tool)) return null
  if (tool === 'text') return { kind: 'overlay', overlay: createTextbox(pageId, point, settings.textStyle) }
  if (tool === 'symbol') return { kind: 'overlay', overlay: createSymbolBox(pageId, point, settings.symbol) }
  if (tool === 'comment') {
    const half = COMMENT_PIN_SIZE / 2
    return { kind: 'overlay', overlay: createComment(pageId, clearOfPins({ x: point.x - half, y: point.y + half }, settings.pins ?? [], page), page) }
  }
  const [start, end] = span(point, SIZE[tool], page)
  if (tool === 'redact') {
    const mark = createRedaction(pageId, start, end, page, settings.redactionFill)
    return mark ? { kind: 'redaction', mark } : null
  }
  const shape = createShape(tool, [start, end], pageId, tool === 'marker' ? settings.markerStyle : settings.shapeStyle)
  return shape ? { kind: 'overlay', overlay: shape } : null
}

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

export type TextSpotKind = 'selection' | 'line' | 'middle'
export interface TextSpot { at: TextSpotKind; point: StrokePoint }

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
export function textSpotNotice(at: TextSpotKind, pageNumber: number): string {
  if (at === 'selection') return `Textfeld auf Seite ${pageNumber} gesetzt, hinter dem markierten Text.`
  if (at === 'line') return `Textfeld auf Seite ${pageNumber} gesetzt, auf der Linie zum Ausfüllen.`
  return `Textfeld auf Seite ${pageNumber} gesetzt, in der Mitte des sichtbaren Bereichs.`
}
