import type { Redaction } from './redactions'
import type { FormValues } from './forms'
import type { DocumentPage, PageSource } from './pages'
import type { MetadataEdit } from './pdf/metadata'
import type { LabelSource } from './labelNumbers'
// Domain model for overlay elements. Pure data, no framework, no PDF libraries.

/** 'zapfdingbats' = symbol font; the text then holds Unicode symbols (✓, ■, …). */
export type OverlayFont = 'helvetica' | 'times' | 'courier' | 'noto-sans' | 'noto-serif' | 'carlito' | 'lato' | 'eb-garamond' | 'roboto-mono' | 'caveat' | 'zapfdingbats'

/** Clipping polygons in element-local coordinates; strokes use page coordinates. */
export interface OverlayClipping { clips?: StrokePoint[][] }
export interface Textbox extends OverlayClipping {
  /** Clockwise rotation of the text baseline; absent in older drafts means zero. */
  rotation?: number
  id: string
  /** The page it sits on; it follows that page wherever the page goes. */
  pageId: string
  /** Position in PDF points, origin bottom-left; y is the text baseline. */
  x: number
  y: number
  text: string
  font: OverlayFont
  fontSize: number
  bold: boolean
  italic: boolean
  /** Drawn as a line under the text (not a font variant). */
  underline: boolean
  /** Set on page labels (T22): the position they replace when applied again. */
  labelGroup?: string
  /** Set on page labels: lets the number follow the page order. */
  label?: LabelSource
  /** Hex color such as #c0392b; absent means black. */
  color?: string
  /** 0…1; absent means opaque. */
  opacity?: number
  /** Set on watermarks (T39.8): what the dialog shows again. A watermark lies over everything and is changed only there. */
  watermark?: WatermarkSource
}

/** The settings a watermark was made with, so its dialog opens with them. */
export interface WatermarkSource {
  /** The text without the date. */
  text: string
  withDate: boolean
  /** Empty means all pages, otherwise like "2-5, 9". */
  range: string
  /** Degrees counter-clockwise on the page as seen; the box's rotation also follows later page turns. */
  angle: number
}

export interface StrokePoint {
  /** Displayed PDF points, origin bottom-left of the visible, rotated page. */
  x: number
  y: number
}

export interface Stroke extends OverlayClipping {
  id: string
  pageId: string
  /** Ordered points relative to the visible, rotated page (bottom-left origin). */
  points: StrokePoint[]
  /** Hex color such as #111111. */
  color: string
  /** Stroke width in PDF points. */
  width: number
}

/** Immutable, locally decoded image source; no expiring blob URL in drafts. */
export interface ImageOverlay extends OverlayClipping {
  kind: 'image'
  id: string
  pageId: string
  /** Displayed page points, bottom-left origin, like strokes. */
  x: number
  y: number
  width: number
  height: number
  /** Clockwise degrees around the rectangle center; missing in older drafts means 0°. */
  rotation?: number
  lockAspectRatio: boolean
  name: string
  pixelWidth: number
  pixelHeight: number
  /** PNG normalized at import, including JPEG EXIF orientation. */
  dataUrl: string
}

export type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow' | 'marker' | 'signature'

/** One step of a filled outline (a typed signature in a handwriting font), in normalized y-up local points. */
export interface OutlineCommand { op: 'M' | 'L' | 'Q' | 'C' | 'Z'; points: StrokePoint[] }
/** A signature's lines in its own box, normalized to 0…1 with y upwards: drawn strokes or the outline of a typed name. */
export type SignatureInk =
  | { kind: 'strokes'; strokes: StrokePoint[][] }
  | { kind: 'outline'; commands: OutlineCommand[] }

/** Editable vector shape in displayed page points, with a clockwise center rotation. */
export interface ShapeOverlay extends OverlayClipping {
  kind: 'shape'
  shape: ShapeKind
  id: string
  pageId: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  fill: string | null
  strokeColor: string | null
  strokeWidth: number
  /** Endpoint direction within the local rectangle (lines/arrows only). */
  flipX?: boolean
  flipY?: boolean
  /** Immutable normalized local points (textmarker only), y-up fractions. */
  markerPoints?: StrokePoint[]
  /** Immutable lines of a placed signature; it scales with its box. */
  signature?: SignatureInk
}

/** A note pinned to a page point (displayed page points, bottom-left origin); exported as a PDF text annotation. */
export interface CommentOverlay extends OverlayClipping {
  kind: 'comment'
  id: string
  pageId: string
  /** The pin's top-left corner on the page (PDF points, y upwards); the pin extends right and down. */
  x: number
  y: number
  note: string
  /** Milliseconds since epoch, for ordering and the annotation date. */
  createdAt: number
}

/** A form field the person set or accepted from a suggestion (T39.4); the export writes it as a real AcroForm field.
 *  Upright in the page as seen (a page turn swaps its sides); displayed page points, bottom-left origin, like images. */
export interface FieldOverlay extends OverlayClipping {
  kind: 'field'
  field: FieldKind
  id: string
  pageId: string
  x: number
  y: number
  width: number
  height: number
  /** The field's name in the PDF, from its caption („Name“, „Geburtsdatum“); made unique at export. */
  name: string
  /** What is typed in or whether it is ticked. */
  value: string | boolean
}
export type FieldKind = 'text' | 'checkbox'

export type Overlay = Textbox | Stroke | ImageOverlay | ShapeOverlay | CommentOverlay | FieldOverlay

export function isComment(overlay: Overlay): overlay is CommentOverlay {
  return 'kind' in overlay && overlay.kind === 'comment'
}

export function isField(overlay: Overlay): overlay is FieldOverlay {
  return 'kind' in overlay && overlay.kind === 'field'
}

export function isShape(overlay: Overlay): overlay is ShapeOverlay {
  return 'kind' in overlay && overlay.kind === 'shape'
}

export type MarkerOverlay = ShapeOverlay & { shape: 'marker'; markerPoints: StrokePoint[] }

export function isMarker(overlay: Overlay): overlay is MarkerOverlay {
  return isShape(overlay) && overlay.shape === 'marker' && Array.isArray(overlay.markerPoints)
}

export type SignatureOverlay = ShapeOverlay & { shape: 'signature'; signature: SignatureInk }

export function isSignature(overlay: Overlay): overlay is SignatureOverlay {
  return isShape(overlay) && overlay.shape === 'signature' && !!overlay.signature
}

export function isImage(overlay: Overlay): overlay is ImageOverlay {
  return 'kind' in overlay && overlay.kind === 'image'
}

export function isStroke(overlay: Overlay): overlay is Stroke {
  return 'points' in overlay
}

export function isTextbox(overlay: Overlay): overlay is Textbox {
  return 'text' in overlay
}

export type WatermarkOverlay = Textbox & { watermark: WatermarkSource }

export function isWatermark(overlay: Overlay): overlay is WatermarkOverlay {
  return isTextbox(overlay) && !!overlay.watermark
}

export function cloneOverlay(overlay: Overlay): Overlay {
  if (overlay.clips) overlay = { ...overlay, clips: overlay.clips.map(polygon => polygon.map(point => ({ ...point }))) }
  if (isShape(overlay) && overlay.signature) return { ...overlay, signature: structuredClone(overlay.signature) }
  if (isShape(overlay) && overlay.markerPoints) return { ...overlay, markerPoints: overlay.markerPoints.map(point => ({ ...point })) }
  if (isStroke(overlay)) return { ...overlay, points: overlay.points.map((point) => ({ ...point })) }
  if (isTextbox(overlay) && overlay.watermark) return { ...overlay, watermark: { ...overlay.watermark } }
  return { ...overlay }
}

export interface EditorState {
  /** Keep secure export enabled even after all rasterized pages are deleted. */
  redactionApplied?: boolean
  redactions?: Redaction[]
  formValues?: FormValues
  pages?: DocumentPage[]
  pageSources?: PageSource[]
  overlays: Overlay[]
  /** Decisions about document info; the export writes them. */
  metadata?: MetadataEdit
}

/** A separate copy of a whole state: later edits cannot reach it. Source bytes never change, so they are shared. */
export function copyEditorState(state: EditorState): EditorState {
  return {
    redactionApplied: state.redactionApplied,
    redactions: structuredClone(state.redactions),
    formValues: structuredClone(state.formValues),
    pages: structuredClone(state.pages),
    pageSources: state.pageSources ? [...state.pageSources] : undefined,
    overlays: state.overlays.map(cloneOverlay),
    metadata: structuredClone(state.metadata),
  }
}

export function assignEditorState(target: EditorState, source: EditorState): void {
  Object.assign(target, copyEditorState(source))
}

/** The overlay's current page position, or -1 when its page is not in this state. */
export const overlayPageIndex = (state: EditorState, overlay: Overlay) =>
  state.pages?.findIndex(page => page.id === overlay.pageId) ?? -1

let counter = 0
export function createId(): string {
  counter += 1
  return `ov-${Date.now().toString(36)}-${counter}`
}

