// Placing a new object without a pointer: the active tool sets it around a point (the middle of what is
// visible of a page). Framework-free (ADR-004); the caller dispatches the result as one command (ADR-002).
import type { Bounds } from './images/geometry'
import type { Overlay, ShapeKind, StrokePoint } from './model'
import { COMMENT_PIN_SIZE, createComment } from './comments'
import { clearOfPins } from './commentPins'
import { createRedaction, type Redaction } from './redactions'
import { createShape, type ShapeStyle } from './shapes'
import { createSymbolBox, createTextbox, type TextStyle } from './textboxes'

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
