// Setzen (T33.2, CONTEXT.md): a new page object with the active tool on a page point, by pointer or by Enter. What each tool
// makes is decided here once for both ways; PageObjects.place sends it as one named command and says what is chosen
// afterwards. Framework-free (ADR-004).
import { COMMENT_PIN_SIZE, createComment } from './comments'
import { clearOfPins, type SeenPin } from './commentPins'
import type { Bounds } from './images/geometry'
import { drawnField } from './formFields/fields'
import type { FieldKind, Overlay, ShapeKind, StrokePoint } from './model'
import { createRedaction, type Redaction } from './redactions'
import { createShape, type ShapeStyle } from './shapes'
import { placeSignature, type Signature } from './signature'
import { stampOverlay } from './stamps'
import type { GlyphBox } from './textCover'
import { createSymbolBox, createTextbox, lineBaseline, type TextStyle } from './textboxes'
import { msg, type Msg } from '../i18n'

export type DrawnShape = Exclude<ShapeKind, 'signature' | 'marker'>
/** Every way something new comes onto a page: the tools by click or Enter, and a picture, a paste, Textmarker from a selection. */
export type PlaceTool = 'text' | 'comment' | 'symbol' | 'stamp' | 'signature' | 'pen' | 'redact' | 'marker' | 'field' | DrawnShape | 'image' | 'paste' | 'markText'
/** By pointer (a click, a press, a drawn gesture) or by keyboard (Enter in the middle of what is visible). */
export type PlaceVia = 'pointer' | 'key'

/** What a placement puts on the page: foil, or pending areas. */
export type Made = { kind: 'overlay'; overlays: readonly Overlay[] } | { kind: 'redaction'; marks: readonly Redaction[] }

/** What the tools take over for the new object. */
export interface PlaceSettings {
  textStyle: TextStyle
  symbol: string
  shapeStyle: ShapeStyle
  markerStyle: ShapeStyle
  redactionFill: Redaction['fill']
  /** The comment pins already on the page: a new one moves aside instead of lying on one (T26.6). */
  pins?: readonly StrokePoint[]
  /** The pin as seen now: a new one keeps off the others by this size, by pointer and by Enter alike (E2). */
  seen?: SeenPin
  /** The page's text (page points from the top left): a textbox set by pointer sits on the line under the press. */
  glyphs?: readonly GlyphBox[]
  /** The armed stamp, drawn as a picture. */
  stamp?: { picture: { dataUrl: string; pixelWidth: number; pixelHeight: number }; text: string }
  /** The signature waiting to be set. */
  signature?: Signature
  /** What the tool „Formularfeld“ sets: a text field or a checkbox. */
  fieldKind?: FieldKind
}

/** Where: the page, its size and the point (PDF points, y upwards). By pointer the press; by Enter the middle of what is seen. */
export interface PlaceSpot { pageId: string; page: Bounds; point: StrokePoint; via: PlaceVia }

/** Starting sizes in page points for Enter, like a short drag. */
const SIZE: Record<DrawnShape | 'marker' | 'redact', { width: number; height: number }> = {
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

const overlay = (item: Overlay | null): Made | null => item ? { kind: 'overlay', overlays: [item] } : null

/**
 * What the tool makes at the spot. By pointer a pin's corner is the press and a textbox sits on the line under it; by Enter
 * the pin is centred on the point. Shapes, areas and Textmarker by pointer are drawn gestures (made by the caller), by Enter
 * a starting size around the point. Null when the tool sets nothing there.
 */
export function placementAt(tool: PlaceTool, { pageId, page, point, via }: PlaceSpot, settings: PlaceSettings): Made | null {
  switch (tool) {
    case 'text': {
      const line = via === 'pointer' && settings.glyphs ? lineBaseline(settings.glyphs, { x: point.x, y: page.height - point.y }) : null
      return overlay(createTextbox(pageId, line === null ? point : { x: point.x, y: page.height - line }, settings.textStyle))
    }
    case 'symbol': return overlay(createSymbolBox(pageId, point, settings.symbol))
    case 'comment': {
      const half = COMMENT_PIN_SIZE / 2, corner = via === 'key' ? { x: point.x - half, y: point.y + half } : point
      return overlay(createComment(pageId, clearOfPins(corner, settings.pins ?? [], page, settings.seen), page))
    }
    case 'stamp': return settings.stamp ? overlay(stampOverlay(settings.stamp.picture, settings.stamp.text, pageId, point, page)) : null
    case 'field': return overlay(drawnField(settings.fieldKind ?? 'text', pageId, [point], page, via === 'key'))
    case 'signature': return settings.signature ? overlay(placeSignature(settings.signature, pageId, point, page)) : null
    case 'redact': {
      const [start, end] = span(point, SIZE.redact, page)
      const mark = createRedaction(pageId, start, end, page, settings.redactionFill)
      return mark ? { kind: 'redaction', marks: [mark] } : null
    }
    case 'marker': case 'rect': case 'ellipse': case 'line': case 'arrow': {
      const [start, end] = span(point, SIZE[tool], page)
      return overlay(createShape(tool, [start, end], pageId, tool === 'marker' ? settings.markerStyle : settings.shapeStyle))
    }
    default: return null
  }
}

/** The undo step's name for each way (E4). Pending areas take the name of PendingRedactions. */
export function placeLabel(tool: PlaceTool, count: number): Msg {
  switch (tool) {
    case 'text': return msg('objects.undo.placeText')
    case 'comment': return msg('objects.undo.placeComment')
    case 'symbol': return msg('objects.undo.placeSymbol')
    case 'stamp': return msg('objects.undo.placeStamp')
    case 'signature': return msg('objects.undo.placeSignature')
    case 'pen': return msg('objects.undo.draw')
    case 'marker': case 'markText': return msg('objects.undo.mark')
    case 'image': return msg('objects.undo.placeImage')
    case 'paste': return msg('objects.undo.paste')
    case 'redact': return msg('export.undo.mark')
    case 'field': return msg('fields.undo.add')
    default: return count > 1 ? msg('objects.undo.placeShapes') : msg('objects.undo.placeShape')
  }
}

/** The tool after setting: a picture and a signature hand over to „Auswählen“, a paste keeps the text tool, the rest stay (E1). */
export function toolAfterPlacing(tool: PlaceTool): { tool: 'select'; keep?: 'text' } | null {
  if (tool === 'image' || tool === 'signature') return { tool: 'select' }
  if (tool === 'paste') return { tool: 'select', keep: 'text' }
  return null
}
