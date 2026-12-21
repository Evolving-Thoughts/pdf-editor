import type { SearchHit } from '../core/search'
import { errorText, t } from '../i18n'
import { RedactionView } from './RedactionView'
import { createRedaction,type Redaction } from '../core/redactions'
import type { NativeWidget } from '../core/forms'
import { NativeFormLayer } from './NativeFormLayer'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react'
import { resolvedOverlayClips } from '../core/overlayClipping'
import { replaceOverlays } from '../core/commands'
import { eraseStrokes, strokeToSvgPath } from '../core/drawing'
import type { EditorStore } from '../core/editorStore'
import { createId, isComment, isField, isImage, isShape, isStroke, isTextbox, isWatermark, type Overlay, type ShapeOverlay, type StrokePoint } from '../core/model'
import { pinSpots, seenPin, type PinSpot } from '../core/commentPins'
import { useTouchPins } from './device'
import type { Made, PlaceSettings, PlaceSpot, PlaceTool } from '../core/placing'
import { DEFAULT_TEXT_STYLE, newTextStyle, SURROUNDING, surroundingStyle, type TextSource, type TextStyle } from '../core/textboxes'
import { CommentView } from './CommentView'
import { swallowNextClick } from './pinTap'
import { pressOf, PRESS_SURFACE } from './focusPlace'
import { CommentMargin, NoteStrip } from './CommentMargin'
import { columnNotes } from './columnNotes'
import { PinPreview } from './pinPreview'
import { RedactionLabels } from './RedactionLabels'
import type { PageMargin } from '../core/pageMargin'
import { NOTE_LINE } from '../core/notePlace'
import { NO_LINK, type NoteLink } from './noteLink'
import type { NotePlace } from '../core/notePlace'
import type { PageSize, PdfHandle } from '../core/pdf/loadPdf'
import { ImageView } from './ImageView'
import { createShape, MARKER_OPACITY, shapeToSvgPath, type ShapeStyle } from '../core/shapes'
import { ShapeView } from './ShapeView'
import { isShapeTool } from './tools'
import { TextboxView } from './TextboxView'
import { WatermarkView } from './WatermarkView'
import { FieldSuggestionLayer, FieldView } from './FieldView'
import type { FieldSuggestionPort } from './useFieldSuggestions'
import { drawnField } from '../core/formFields/fields'
import type { FieldKind } from '../core/model'
import type { Tool } from './tools'
import { boxStyle, pageRectOf, type PageRect } from '../core/rects'
import { pageRectToScreen } from '../core/viewport'
import { Icon } from './Icon'
import { GroupFrame } from './GroupSelection'
import { tabIntoGroupBar } from './groupBarTab'
import { usePageSelection } from './usePageSelection'
import { isSelected, NO_SELECTION, NOT_PICKING, selectedIds, selectIds, selectionUnits, showsGroup, soleId, type Picking, type Selection, type SelectionUnit } from '../core/selection'
import { placeSignature, type Signature } from '../core/signature'
import { snapMarks, wordBoxes, type GlyphBox } from '../core/textCover'
import { bandMarkers, markerBands } from '../core/textHighlight'
import type { AreaText } from '../core/pendingRedactions'
import type { LoadPageText } from '../core/textCache'
import { keyRouter, KEY_ORDER } from './keyRouter'
import { pagePointToScreen } from '../core/viewport'

const noPicking = () => {}

interface PageViewProps {
  searchHits?: SearchHit[]
  activeSearchHit?: SearchHit

  redactionFill?: Redaction['fill']
  nativeWidgets?: NativeWidget[]
  highlightFields?: boolean
  onFormError?: (message: string) => void
  pdf: PdfHandle
  readOnly?: boolean
  pageIndex: number
  pageId: string
  zoom: number
  tool: Tool
  overlays: Overlay[]
  store: EditorStore
  /** What is selected (T26.16); the views still select one thing at a time through `onSelect`. */
  selection: Selection
  onSelection: (selection: Selection) => void
  onSelect: Dispatch<SetStateAction<string | null>>
  /** „Auswählen“ (touch) runs on this page: every chosen object is marked alike, taps add and take away (T26.16). */
  picking?: boolean
  onPicking?: (picking: Picking) => void
  strokeColor?: string
  strokeWidth?: number
  onImageDrop: (file: File, pageIndex: number, point: StrokePoint) => void
  /** Setzen (T33.2): the tool at a press, or what a drawn gesture made, as one step that chooses it. */
  onPlace?: (tool: PlaceTool, what: { at: PlaceSpot; settings?: Partial<PlaceSettings> } | { made: Made }) => unknown
  /** The ready signature: it follows the pointer over the page, faint, where a click would set it. */
  readySignature?: Signature | null
  shapeStyle: ShapeStyle
  markerStyle: ShapeStyle
  eraserRadius?: number
  /** Settings for the next new textbox. */
  textStyle?: TextStyle
  /** `surrounding`: a new textbox takes the size of the text it is set on or beside (T25.5). */
  textSource?: TextSource
  onTextStyle?: (style: TextStyle, chosen: { size: boolean; font: boolean }) => void
  /** Reading-order numbers of the document's comments. */
  commentNumbers?: ReadonlyMap<string, number>
  /** Where the notes of its comments stand: the column right of the page (T25.3) or the strip under it (T26.7). */
  notes?: NotePlace
  /** The free column right of the page (88 px and wider): labels of pending redactions stand there (T26.8). */
  labelMargin?: PageMargin
  /** „Folie abheben“: edits fade away and the page is only looked at. */
  lifted?: boolean
  /** While lifted: the page's text before it was changed, drawn over the current page. */
  original?: { pdf: PdfHandle; pageNumber: number }
  /** Edits lie on this page: it gets the foil's edge. */
  onFoil?: boolean
  /** Areas of signatures and drawings, for their foil edge (page points, y upwards). */
  inkBounds?: PageRect[]
  /** The active tool can set its object by Enter: the page takes the focus and says so. */
  placeHint?: string
  /** Marks the selected text for redaction; absent while that is not possible. */
  onRedactSelection?: () => void
  /** „Markieren“ at a text selection: a Textmarker over the selected text. */
  onMarkSelection?: () => void
  /** Touch: where the ready signature rests until a tap sets it (page points), since no pointer moves over the page. */
  restingGhost?: StrokePoint
  /** The page's glyphs: a drawn redaction area snaps to the lines it touches. */
  loadText?: LoadPageText
  /** What lies under each pending area. */
  areaText?: (id: string) => AreaText
  /** What the tool „Formularfeld“ draws. */
  fieldKind?: FieldKind
  /** The field suggestions of the document (T39.4); absent: none. */
  fieldSuggestions?: FieldSuggestionPort
}

/** The text a drawn redaction area snaps to; `glyphs` null: the text could not be read, so areas stay as drawn. */
interface SnapText { pdf: PdfHandle; pageIndex: number; glyphs: readonly GlyphBox[] | null }

interface DrawingGesture {
  pointerId: number
  pdf: PdfHandle
  tool: Tool
  version: number
  style: ShapeStyle
  zoom: number
  color: string
  width: number
  radius: number
  points: StrokePoint[]
  /** Redaction only: Alt is held, the area stays exactly as drawn instead of snapping to the text. */
  free: boolean
}

export function PageView({
  searchHits = [], activeSearchHit, redactionFill = 'black', nativeWidgets = [], highlightFields = false, onFormError,
  pdf, readOnly = false, pageIndex, pageId, zoom, tool, overlays, store, selection, onSelection, onSelect, picking = false, onPicking = noPicking,
  shapeStyle, markerStyle, onImageDrop, onPlace, readySignature = null, strokeColor = '#111111', strokeWidth = 3, eraserRadius = 8,
  textStyle = DEFAULT_TEXT_STYLE, textSource = SURROUNDING, onTextStyle, commentNumbers, notes, labelMargin, lifted = false, original, onFoil = false, inkBounds = [], placeHint, onRedactSelection, onMarkSelection, restingGhost, loadText, areaText, fieldKind = 'text', fieldSuggestions,
}: PageViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const textLayerRef = useRef<HTMLDivElement>(null)
  const textPointerRef = useRef<{ x: number; y: number } | null>(null)
  const selectedId = picking ? null : soleId(selection)
  const grouped = (id: string) => (picking || selection.kind === 'many') && isSelected(selection, id)
  const groupShown = showsGroup(selection, overlays)
  // Chosen drawings carry an outline of their own once there is more than one thing in the group (a freehand line has no box to outline).
  const units = groupShown ? selectionUnits(overlays.filter(overlay => overlay.pageId === pageId), selectedIds(selection)) : []
  const chosenInk = picking || units.length > 1 ? units.flatMap(unit => unit.box ? [unit] : []) : []
  const inkPickable = !readOnly && !lifted && tool === 'select'
  // A freehand drawing has no element of its own to focus: one over its outline, in the order of its first stroke, takes Tab like
  // any other object and chooses it.
  const drawings = useMemo(() => {
    if (!inkPickable) return new Map<string, SelectionUnit>()
    const strokes = overlays.filter(overlay => overlay.pageId === pageId && isStroke(overlay))
    return new Map(selectionUnits(strokes, strokes.map(stroke => stroke.id)).filter(unit => unit.box).map(unit => [unit.key, unit]))
  }, [inkPickable, overlays, pageId])
  const [hasText, setHasText] = useState<{ pdf: PdfHandle; pageIndex: number; value: boolean } | null>(null)
  const [noTextHint, setNoTextHint] = useState(false)
  const selectableText = !readOnly && tool === 'select'
  const pageHasNoText = hasText?.pdf === pdf && hasText.pageIndex === pageIndex && !hasText.value
  const [pageSize, setPageSize] = useState<PageSize | null>(null)
  const [pinPreview] = useState(() => new PinPreview())
  const pageSelection = usePageSelection({ page: wrapperRef, pageId, pageSize, zoom, tool, readOnly, store, selection, onSelection, onSelect, picking, onPicking, pinPreview })
  const [renderError, setRenderError] = useState<{ pdf: PdfHandle; pageIndex: number; zoom: number; problem: unknown } | null>(null)
  const gestureRef = useRef<DrawingGesture | null>(null)
  const [preview, setPreview] = useState<DrawingGesture | null>(null)
  const previewPoints = preview && preview.pdf === pdf && preview.tool === tool && preview.zoom === zoom && preview.version === store.getVersion()
    ? preview.points : []
  const [ghostAt, setGhostAt] = useState<StrokePoint | null>(null)
  const ghostPoint = ghostAt ?? restingGhost
  const ghost = tool === 'signature' && readySignature && ghostPoint && pageSize ? placeSignature(readySignature, pageId, ghostPoint, pageSize, 'ghost') : null
  const drawing = tool === 'redact' || tool === 'pen' || tool === 'eraser' || tool === 'field' || isShapeTool(tool)
  const suggestionKey = !readOnly && pageSize ? fieldSuggestions?.keyFor(pageId) ?? null : null
  const suggestionSession = fieldSuggestions?.session
  useEffect(() => { if (suggestionKey) suggestionSession?.search(pageId, suggestionKey) }, [suggestionKey, suggestionSession, pageId])
  const [snapText, setSnapText] = useState<SnapText | null>(null)
  const glyphs = snapText?.pdf === pdf && snapText.pageIndex === pageIndex ? snapText.glyphs : null
  // A selected textbox keeps its handles off the text around it (T25.4).
  const textboxSelected = !!selectedId && overlays.some(overlay => overlay.id === selectedId && overlay.pageId === pageId && isTextbox(overlay))
  const pageComments = useMemo(() => overlays.filter(isComment).filter(comment => comment.pageId === pageId), [overlays, pageId])
  // The text tool reads it too: a new textbox takes the size of the text around it; pins keep off the words (T26.6).
  const pageMarks = useMemo(() => (store.state.redactions ?? []).filter(mark => mark.pageId === pageId), [store.state.redactions, pageId])
  // … and the labels of pending areas keep off the words (T26.8).
  const needsText = tool === 'redact' || tool === 'text' || tool === 'comment' || textboxSelected || pageComments.length > 0 || pageMarks.length > 0
  useEffect(() => {
    if (!needsText || !loadText) return
    let cancelled = false
    loadText(pageIndex).then(text => { if (!cancelled) setSnapText({ pdf, pageIndex, glyphs: text.glyphs }) },
      () => { if (!cancelled) setSnapText({ pdf, pageIndex, glyphs: null }) })
    return () => { cancelled = true }
  }, [needsText, loadText, pdf, pageIndex])
  const words = useMemo(() => glyphs ? wordBoxes(glyphs) : [], [glyphs])
  const touch = useTouchPins()
  const seen = useMemo(() => seenPin(zoom, touch), [zoom, touch])
  const { size: pinSize, spacing: pinGap } = seen
  const pins = useMemo(() => {
    if (!pageSize || !pageComments.length) return new Map<string, PinSpot>()
    const ordered = [...pageComments].sort((a, b) => (commentNumbers?.get(a.id) ?? 0) - (commentNumbers?.get(b.id) ?? 0))
    return pinSpots(ordered.map(comment => ({ id: comment.id, left: comment.x, top: pageSize.height - comment.y })), words, pageSize, pinSize, pinGap)
  }, [pageComments, commentNumbers, words, pageSize, pinSize, pinGap])
  const [link, setLink] = useState<NoteLink>(NO_LINK)
  const [movingMark, setMovingMark] = useState<string | null>(null)
  const onMarkMoving = useCallback((id: string, moving: boolean) => setMovingMark(current => moving ? id : current === id ? null : current), [])
  const noteBands = useMemo(() => {
    if (notes?.kind !== 'column' || !pageSize) return []
    const { shown, tops } = columnNotes(pageComments, pins, zoom, pageSize, pinSize * zoom)
    return shown.map(note => ({ top: tops.get(note.comment.id)!, bottom: tops.get(note.comment.id)! + NOTE_LINE }))
  }, [notes?.kind, pageComments, pins, zoom, pageSize, pinSize])
  const snapping = preview?.tool === 'redact' || preview?.tool === 'marker'
  useEffect(() => {
    if (!snapping) return
    // Alt pressed or let go while the pointer rests still switches between snapping and free at once.
    const toggle = (event: KeyboardEvent) => {
      const gesture = gestureRef.current
      if (event.key !== 'Alt' || !gesture || (gesture.tool !== 'redact' && gesture.tool !== 'marker')) return
      event.preventDefault()
      gesture.free = event.type === 'keydown'
      setPreview({ ...gesture, points: [...gesture.points] })
    }
    const stops = (['keydown', 'keyup'] as const).map(type => keyRouter.add({ phase: 'late', order: KEY_ORDER.drawing, type, handle: toggle }))
    return () => stops.forEach(stop => stop())
  }, [snapping])
  /** The area as drawn and, unless Alt is held, grown over every line and word it cuts; `more`: the other half of a word divided at a line end. */
  const drawnRedaction = (points: StrokePoint[], free: boolean) => {
    const drawn = createRedaction(pageId, points[0], points.at(-1)!, pageSize!, redactionFill)
    const [mark = drawn, ...more] = drawn && glyphs && !free ? snapMarks(drawn, glyphs, pageSize!) : []
    return { drawn, mark, more }
  }
  /** Several things made in one go are chosen together, so the next setting reaches all of them. */
  /** The marker as drawn or, over text and unless Alt is held, one marker per line on the whole words it crosses. */
  const drawnMarkers = (points: StrokePoint[], free: boolean, style: ShapeStyle): ShapeOverlay[] => {
    const bands = glyphs && !free ? markerBands(points, glyphs, pageSize!.height, style.strokeWidth / 2) : []
    if (bands.length) return bandMarkers(bands, pageId, pageSize!.height, style)
    const shape = createShape('marker', points, pageId, style)
    return shape ? [shape] : []
  }

  useEffect(() => {
    let cancelled = false
    void pdf.getPageSize(pageIndex + 1).then((size) => {
      if (!cancelled) setPageSize(size)
    }).catch(error => {
      // A superseded preview may be destroyed while its page size is loading.
      if (!cancelled) console.warn(error)
    })
    return () => {
      cancelled = true
    }
  }, [pdf, pageIndex])

  useEffect(() => {
    let cancelled = false
    // Aborting removes queued work and cancels running work of an unmounted page.
    const controller = new AbortController()
    if (canvasRef.current) void pdf.renderPage(pageIndex + 1, canvasRef.current, zoom, controller.signal).then(() => {
      if (!cancelled) setRenderError(null)
    }).catch(error => {
      if (!cancelled) setRenderError({ pdf, pageIndex, zoom, problem: error })
    })
    return () => { cancelled = true; controller.abort() }
  }, [pdf, pageIndex, zoom])

  // Text selection belongs to the select tool only, so drawing never hits text spans.
  useEffect(() => {
    const layer = textLayerRef.current
    if (!selectableText || !layer) return
    const controller = new AbortController()
    void pdf.renderTextLayer(pageIndex + 1, layer, zoom, controller.signal).then(value => {
      if (controller.signal.aborted) return
      const end = document.createElement('div')
      end.className = 'endOfContent'
      layer.append(end)
      setHasText({ pdf, pageIndex, value })
    }).catch(error => {
      // Aborted layers are expected; a missing layer never blocks the page itself.
      if (!controller.signal.aborted) console.warn(error)
    })
    return () => {
      controller.abort()
      const selection = window.getSelection()
      if (selection?.anchorNode && layer.contains(selection.anchorNode)) selection.removeAllRanges()
      layer.replaceChildren()
    }
  }, [pdf, pageIndex, zoom, selectableText])

  // „Schwärzen“ and „Markieren“ sit at the end of a text selection that ends on this page, right after the text in tab order.
  const [selectionEnd, setSelectionEnd] = useState<{ left: number; top: number } | null>(null)
  const canMarkSelection = !readOnly && !!onMarkSelection, canRedactSelection = selectableText && (!!onRedactSelection || canMarkSelection)
  useEffect(() => {
    if (!canRedactSelection) return
    const update = () => {
      const layer = textLayerRef.current, wrapper = wrapperRef.current, selection = window.getSelection()
      const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null
      if (!layer || !wrapper || !range || !layer.contains(range.endContainer)) { setSelectionEnd(null); return }
      const page = wrapper.getBoundingClientRect()
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.bottom > page.top && rect.top < page.bottom)
      const last = rects.at(-1)
      if (!last) { setSelectionEnd(null); return }
      const below = last.bottom - page.top + 6, room = page.height - 52
      setSelectionEnd({ left: Math.min(page.width - 4, Math.max(250, last.right - page.left)), top: below < room ? below : Math.max(0, last.top - page.top - 50) })
    }
    document.addEventListener('selectionchange', update)
    return () => { document.removeEventListener('selectionchange', update); setSelectionEnd(null) }
  }, [canRedactSelection, zoom])

  useEffect(() => {
    if (!noTextHint) return
    const timer = setTimeout(() => setNoTextHint(false), 5000)
    return () => clearTimeout(timer)
  }, [noTextHint])

  const onTextLayerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'a') return
    event.preventDefault()
    const selection = window.getSelection(), range = document.createRange()
    range.selectNodeContents(event.currentTarget)
    selection?.removeAllRanges()
    selection?.addRange(range)
  }

  const onPagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return
    if (!event.isPrimary || event.button !== 0 || gestureRef.current) return
    // Only a press on the paper is the page's: objects, their grips, bars and form fields keep theirs (core pressOwner).
    if (pressOf(event, { tool }).kind !== 'paper') return
    if (tool === 'select') {
      if (!pageSelection.startBand(event) && !picking) onSelect(null)
      return
    }
    // Text, symbol and comment tools set their object at the press (Setzen, T33.2).
    if (!pageSize || !wrapperRef.current) return
    // Prevent the browser's mousedown default from moving focus to the
    // (non-focusable) canvas, which would undo the textarea autofocus.
    event.preventDefault()
    const rect = wrapperRef.current.getBoundingClientRect()
    const cssX = event.clientX - rect.left
    const cssY = event.clientY - rect.top
    if (drawing) {
      // Keep the previous completed selection/options while painting another shape.
      if (!isShapeTool(tool)) onSelect(null)
      gestureRef.current = {
        pointerId: event.pointerId, pdf, tool, zoom, version: store.getVersion(), style: { ...(tool === 'marker' ? markerStyle : shapeStyle) }, color: strokeColor,
        width: strokeWidth, radius: eraserRadius, free: event.altKey,
        points: [pointFrom(event.clientX, event.clientY)],
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      setPreview({ ...gestureRef.current, points: [...gestureRef.current.points] })
      return
    }
    if (tool === 'stamp' || tool === 'signature') {
      onPlace?.(tool, { at: { pageId, page: pageSize, point: pointFrom(event.clientX, event.clientY), via: 'pointer' } })
      return
    }
    if (tool !== 'comment' && tool !== 'text' && tool !== 'symbol') return
    const point = { x: cssX / zoom, y: pageSize.height - cssY / zoom }
    // Like the text around it (T26.14): a new textbox takes its size and font, and sits on the line under the press.
    const settings: Partial<PlaceSettings> = tool === 'comment' ? { seen }
      : { glyphs: glyphs ?? undefined, textStyle: newTextStyle(textStyle, textSource, surroundingStyle(glyphs ?? [], { x: point.x, y: cssY / zoom })) }
    onPlace?.(tool, { at: { pageId, page: pageSize, point, via: 'pointer' }, settings })
    if (tool === 'comment' && event.pointerType === 'touch') swallowNextClick()
  }

  const pointFrom = (clientX: number, clientY: number): StrokePoint => {
    const rect = wrapperRef.current!.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(pageSize!.width, (clientX - rect.left) / zoom)),
      y: Math.max(0, Math.min(pageSize!.height, pageSize!.height - (clientY - rect.top) / zoom)),
    }
  }

  const appendPoints = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId || !pageSize) return
    if (gesture.pdf !== pdf || gesture.zoom !== zoom || gesture.tool !== tool || gesture.version !== store.getVersion()) return
    gesture.free = event.altKey
    const coalesced = event.nativeEvent.getCoalescedEvents?.() ?? []
    const samples = coalesced.length ? coalesced : [event]
    for (const sample of samples) {
      const point = pointFrom(sample.clientX, sample.clientY)
      const last = gesture.points[gesture.points.length - 1]
      if (last.x !== point.x || last.y !== point.y) gesture.points.push(point)
    }
    setPreview({ ...gesture, points: [...gesture.points] })
  }

  const cancelDrawing = (event: React.PointerEvent<HTMLDivElement>) => {
    if (gestureRef.current?.pointerId !== event.pointerId) return
    gestureRef.current = null
    setPreview(null)
  }

  const finishDrawing = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    if (gesture.pdf !== pdf || gesture.zoom !== zoom || gesture.tool !== tool || gesture.version !== store.getVersion()) {
      cancelDrawing(event)
      return
    }
    appendPoints(event)
    gestureRef.current = null
    setPreview(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (gesture.tool === 'pen') {
      onPlace?.('pen', { made: { kind: 'overlay', overlays: [{ id: createId(), pageId, points: gesture.points, color: gesture.color, width: gesture.width }] } })
    } else if (gesture.tool === 'redact') {
      const { mark, more } = drawnRedaction(gesture.points, gesture.free)
      if (mark) onPlace?.('redact', { made: { kind: 'redaction', marks: [mark, ...more] } })
    } else if (gesture.tool === 'field') {
      onPlace?.('field', { made: { kind: 'overlay', overlays: [drawnField(fieldKind, pageId, gesture.points, pageSize!)] } })
    } else if (gesture.tool === 'marker') {
      const markers = drawnMarkers(gesture.points, gesture.free, gesture.style)
      onPlace?.('marker', { made: { kind: 'overlay', overlays: markers } })
    } else if (isShapeTool(gesture.tool)) {
      const shape = createShape(gesture.tool, gesture.points, pageId, gesture.style)
      if (shape) onPlace?.(gesture.tool, { made: { kind: 'overlay', overlays: [shape] } })
    } else {
      const before = store.state.overlays
      const after = eraseStrokes(before, pageId, gesture.points, gesture.radius)
      if (after !== before) store.dispatch(replaceOverlays(before, after))
    }
  }

  const redactionPreview = tool === 'redact' && previewPoints.length ? drawnRedaction(previewPoints, preview!.free) : null
  const fieldPreview = tool === 'field' && previewPoints.length > 1 && pageSize ? drawnField(fieldKind, pageId, previewPoints, pageSize) : null
  const shapePreviews = !isShapeTool(tool) || !previewPoints.length ? []
    : tool === 'marker' ? drawnMarkers(previewPoints, preview!.free, preview!.style) : [createShape(tool, previewPoints, pageId, preview!.style)].filter(shape => !!shape)
  const notesInteractive = !readOnly && (tool === 'select' || tool === 'comment')
  /** A tap on a note in the strip opens its pin and brings the pin into view, with room for its note. */
  const openFromStrip = (id: string) => {
    onSelect(id)
    const pin = wrapperRef.current?.querySelector(`.comment-pin[data-comment-id="${CSS.escape(id)}"]`), view = pin?.closest('.pages')
    if (!pin || !view) return
    const at = pin.getBoundingClientRect(), shown = view.getBoundingClientRect(), room = 48
    if (at.top < shown.top + room) view.scrollTop -= shown.top + room - at.top
    else if (at.bottom > shown.bottom - room) view.scrollTop += at.bottom - shown.bottom + room
  }
  return (
    <>
    {/* Its own anchor of no height before the page, so the page keeps its offsetParent (scroll code measures from it). */}
    {notes?.kind === 'column' && pageSize && pageComments.length > 0 && <div className="comment-margin-anchor">
      <CommentMargin comments={pageComments} numbers={commentNumbers} zoom={zoom} pageSize={pageSize}
        margin={notes} selectedId={selectedId} interactive={notesInteractive} lifted={lifted} onSelect={onSelect}
        pins={pins} pinPixels={pinSize * zoom} link={link} onLink={setLink} preview={pinPreview} />
    </div>}
    {pageSize && pageMarks.length > 0 && areaText && <div className="redaction-labels-anchor">
      <RedactionLabels marks={pageMarks} text={areaText} zoom={zoom} pageSize={pageSize} margin={labelMargin ?? { kind: 'none' }}
        words={words} taken={noteBands} moving={movingMark} lifted={lifted} />
    </div>}
    <div
      className={`page${lifted ? ' lifted' : ''}${tool==='redact'?' redact-tool':''}${tool === 'text' ? ' text-tool' : ''}${tool === 'comment' ? ' comment-tool' : ''}${tool === 'symbol' || tool === 'stamp' || tool === 'signature' ? ' symbol-tool' : ''}${drawing ? ' drawing-tool' : ''}`}
      ref={wrapperRef}
      data-page-index={pageIndex}
      data-foil={onFoil || undefined}
      inert={readOnly}
      {...(placeHint && !readOnly ? { tabIndex: 0, role: 'group', 'aria-label': t.pages.view.page(pageIndex + 1), 'aria-description': placeHint } : {})}
      style={{pointerEvents: readOnly ? 'none' : undefined, overflow: store.state.pages?.[pageIndex]?.cropped ? 'hidden' : undefined}}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
      onDrop={event => {
        event.preventDefault()
        const file = event.dataTransfer.files[0]
        if (file && (file.type==='application/pdf' || /\.pdf$/i.test(file.name))) return
        if (!readOnly && file && pageSize) onImageDrop(file, pageIndex, pointFrom(event.clientX, event.clientY))
      }}
      {...pageSelection.capture}
      onPointerDown={onPagePointerDown}
      onPointerMove={event => {
        if (tool === 'signature' && readySignature && pageSize && event.pointerType !== 'touch') setGhostAt(pointFrom(event.clientX, event.clientY))
        appendPoints(event)
      }}
      onPointerLeave={() => setGhostAt(null)}
      onPointerUp={finishDrawing}
      onPointerCancel={cancelDrawing}
      onLostPointerCapture={cancelDrawing}
    >
      <canvas ref={canvasRef} />
      {original && <OriginalCanvas pdf={original.pdf} pageNumber={original.pageNumber} zoom={zoom} />}
      {selectableText && <div
        ref={textLayerRef}
        className="textLayer"
        tabIndex={0}
        role="region"
        aria-label={pageHasNoText ? t.pages.view.noTextLayer(pageIndex + 1) : t.pages.view.text(pageIndex + 1)}
        onKeyDown={onTextLayerKeyDown}
        onFocus={event => { if (pageHasNoText && event.currentTarget.matches(':focus-visible')) setNoTextHint(true) }}
        onPointerDown={event => {
          textPointerRef.current = { x: event.clientX, y: event.clientY }
          event.currentTarget.classList.add('selecting')
        }}
        onPointerUp={event => {
          event.currentTarget.classList.remove('selecting')
          const start = textPointerRef.current
          textPointerRef.current = null
          if (pageHasNoText && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) setNoTextHint(true)
        }}
        onPointerCancel={event => event.currentTarget.classList.remove('selecting')}
      />}
      {canRedactSelection && selectionEnd && <div role="group" aria-label={t.pages.view.selection} className="selection-actions" {...PRESS_SURFACE} style={{ left: selectionEnd.left, top: selectionEnd.top }}
        onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()}>
        {canMarkSelection && <button type="button" className="selection-mark" aria-label={t.pages.view.markSelection} onClick={onMarkSelection}>
          <Icon name="marker" size={18} />{t.pages.view.mark}
        </button>}
        {onRedactSelection && <button type="button" className="selection-redact" aria-label={t.pages.view.redactSelection} onClick={onRedactSelection}>
          <Icon name="redact" size={18} />{t.pages.view.redact}
        </button>}
      </div>}
      {selectableText && pageHasNoText && noTextHint && <p role="status" className="page-no-text">{t.pages.view.noText}</p>}
      {renderError?.pdf === pdf && renderError.pageIndex === pageIndex && renderError.zoom === zoom && <p role="alert">{errorText(renderError.problem, t.pages.view.renderFailed)}</p>}
      {pageSize && !!searchHits.length && <svg className="search-highlights" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
        {searchHits.flatMap((hit,index)=>hit.polygons.map((polygon,part)=><polygon key={`${index}-${part}`} data-search-active={hit===activeSearchHit?'true':undefined} points={polygon.map(p=>`${p.x},${p.y}`).join(' ')} className={hit===activeSearchHit?'active':''}/>))}
      </svg>}
      {pageSize && nativeWidgets.some(field => field.pageIndex === pageIndex) && <NativeFormLayer fields={nativeWidgets.filter(field => field.pageIndex === pageIndex)} store={store} interactive={!readOnly && (tool === 'select' || tool === 'text')} highlight={highlightFields} zoom={zoom} onSelect={onSelect} onError={onFormError} />}
      {pageSize &&
        overlays
          .filter((overlay) => overlay.pageId === pageId)
          .map((overlay) => {
            const element: ReactNode = isStroke(overlay) ? (
            <svg key={overlay.id} className="stroke-layer" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
              <path className="stroke" d={strokeToSvgPath(overlay.points, pageSize.height)} fill="none"
                stroke={overlay.color} strokeWidth={overlay.width} strokeLinecap="round" strokeLinejoin="round" />
              {/* A wider, unseen line to press on, so a thin stroke can be chosen and moved (T27.7). */}
              {inkPickable && <path className="stroke-hit" data-stroke-id={overlay.id} d={strokeToSvgPath(overlay.points, pageSize.height)} fill="none"
                stroke="transparent" strokeWidth={Math.max(overlay.width, 14 / zoom)} strokeLinecap="round" strokeLinejoin="round" />}
            </svg>
          ) : isImage(overlay) ? (
            <ImageView key={overlay.id} image={overlay} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} grouped={grouped(overlay.id)} tool={tool} store={store} onSelect={onSelect} />
          ) : isShape(overlay) ? (
            <ShapeView key={overlay.id} shape={overlay} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} grouped={grouped(overlay.id)} tool={tool} store={store} onSelect={onSelect} />
          ) : isComment(overlay) ? (
            <CommentView key={overlay.id} comment={overlay} number={commentNumbers?.get(overlay.id) ?? 0} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} grouped={grouped(overlay.id)} tool={tool} store={store} onSelect={onSelect} inMargin={notes?.kind === 'column'}
              spot={pins.get(overlay.id)} pins={pageComments} seen={seen} link={link} onLink={setLink} words={words} preview={pinPreview} />
          ) : isField(overlay) ? (
            <FieldView key={overlay.id} field={overlay} zoom={zoom} pageSize={pageSize} selected={overlay.id === selectedId} tool={readOnly ? 'select' : tool} store={store} onSelect={onSelect} />
          ) : isWatermark(overlay) ? (
            <WatermarkView key={overlay.id} mark={overlay} pageSize={pageSize} />
          ) : (
            <TextboxView key={overlay.id} box={overlay} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} grouped={grouped(overlay.id)} tool={tool} store={store} onSelect={onSelect} onStyle={onTextStyle} text={overlay.id === selectedId ? glyphs : null} />
          )
            const clipped = resolvedOverlayClips(overlay).reduceRight<ReactNode>((child, polygon, clipIndex) => (
              <div key={`${overlay.id}-clip-${clipIndex}`} className="overlay-clip" style={{ clipPath: `polygon(${polygon.map(p => { const at = pagePointToScreen(p, pageSize.height, zoom); return `${at.left}px ${at.top}px` }).join(',')})` }}>{child}</div>
            ), element)
            const drawing = drawings.get(overlay.id)
            if (!drawing?.box) return clipped
            const chosen = drawing.ids.every(id => isSelected(selection, id))
            return <Fragment key={overlay.id}>{clipped}
              <div className="ink-focus" data-ink-of={drawing.key} tabIndex={0} role="group" aria-label={t.objects.drawing.name}
                style={boxStyle(pageRectToScreen(drawing.box, pageSize.height, zoom), 2)}
                onFocus={() => { if (!chosen) onSelection(selectIds(drawing.ids)) }} onKeyDown={tabIntoGroupBar} />
            </Fragment>
          })}
      {pageSize && suggestionSession && suggestionKey && <FieldSuggestionLayer session={suggestionSession} pageId={pageId} pageSize={pageSize} zoom={zoom} tool={tool} store={store} onSelect={onSelect} />}
      {pageSize && fieldPreview && <div className="field-preview" data-field={fieldPreview.field} aria-hidden="true" style={boxStyle(pageRectToScreen(pageRectOf(fieldPreview), pageSize.height, zoom))} />}
      {pageSize && inkBounds.length > 0 && <svg className="foil-edges" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
        {inkBounds.map((box, index) => { const edge = boxStyle(pageRectToScreen(box, pageSize.height, 1), 3)
          return <rect key={index} className="foil-edge" x={edge.left} y={edge.top} width={edge.width} height={edge.height} rx="2" /> })}
      </svg>}
      {pageSize && previewPoints.length > 0 && tool!=='redact' && tool !== 'field' && !isShapeTool(tool) && (
        <svg className="stroke-layer" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
          <path className="stroke-preview" d={strokeToSvgPath(previewPoints, pageSize.height)} fill="none"
            stroke={tool === 'eraser' ? '#2783de' : preview?.color}
            strokeWidth={tool === 'eraser' ? (preview?.radius ?? eraserRadius) * 2 : preview?.width}
            opacity={tool === 'eraser' ? 0.25 : 1} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {pageSize && pageMarks.map(mark=><RedactionView key={mark.id} mark={mark} zoom={zoom} pageSize={pageSize} selected={selectedId===mark.id} grouped={grouped(mark.id)} tool={tool} store={store} onSelect={onSelect} readOnly={readOnly} text={areaText?.(mark.id)} onMoving={onMarkMoving}/>)}
      {pageSize && chosenInk.map(unit => <div key={unit.key} className="ink-chosen" data-grouped="" aria-hidden="true"
        style={boxStyle(pageRectToScreen(unit.box!, pageSize.height, zoom), 2)} />)}
      {pageSize && (groupShown || picking) && <GroupFrame page={wrapperRef} pageId={pageId} pageSize={pageSize} zoom={zoom} selection={selection}
        store={store} picking={picking} onDone={() => { onPicking(NOT_PICKING); onSelection(NO_SELECTION) }} />}
      {pageSelection.band && <div className="selection-band" aria-hidden="true" style={pageSelection.band} />}
      {ghost && pageSize && <svg className="signature-ghost" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
        <g transform={`translate(${ghost.x},${pageSize.height - ghost.y - ghost.height})`}>
          <rect width={ghost.width} height={ghost.height} rx="2" />
          <path d={shapeToSvgPath(ghost)} fill={ghost.fill ?? 'none'} stroke={ghost.strokeColor ?? 'none'} strokeWidth={ghost.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>}
      {pageSize && redactionPreview?.mark && <RedactionPreview {...redactionPreview} mark={redactionPreview.mark} free={preview!.free} zoom={zoom} pageHeight={pageSize.height} />}
      {pageSize && shapePreviews.length > 0 && <svg className="stroke-layer" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true"
        style={tool === 'marker' ? {mixBlendMode:'multiply'} : undefined}>
        {shapePreviews.map(shapePreview => <g key={shapePreview.id} transform={`translate(${shapePreview.x},${pageSize.height-shapePreview.y-shapePreview.height})`}>
          <path className="shape-preview" d={shapeToSvgPath(shapePreview)} fill={shapePreview.fill ?? 'none'} stroke={shapePreview.strokeColor ?? 'none'}
            strokeWidth={shapePreview.strokeWidth} strokeLinecap="round" strokeLinejoin="round" opacity={tool === 'marker' ? MARKER_OPACITY : 1} />
        </g>)}
      </svg>}
    </div>
    {notes?.kind === 'strip' && pageSize && <NoteStrip comments={pageComments} numbers={commentNumbers} height={notes.height} selectedId={selectedId}
      interactive={notesInteractive} lifted={lifted} onOpen={openFromStrip} link={link} onLink={setLink} preview={pinPreview} />}
    </>
  )
}

/** Its own canvas, so the current page's canvas keeps its picture and two documents never draw on one canvas. */
const placed = (mark: Redaction, zoom: number, pageHeight: number) =>
  boxStyle(pageRectToScreen(pageRectOf(mark), pageHeight, zoom))

/** While drawing: the area that will be marked, the frame as drawn where snapping grew it, and a word on what happened. */
function RedactionPreview({ drawn, mark, more, free, zoom, pageHeight }: { drawn: Redaction | null; mark: Redaction; more: Redaction[]; free: boolean; zoom: number; pageHeight: number }) {
  const snapped = !!drawn && (drawn !== mark || more.length > 0), area = placed(mark, zoom, pageHeight)
  const note = free ? t.pages.view.drawnFree : snapped ? t.pages.view.snapped : null
  return <>
    <div className={`redaction-overlay preview ${mark.fill}${snapped ? ' snapped' : ''}`} style={{ ...area, pointerEvents: 'none' }} />
    {more.map(piece => <div key={piece.id} className={`redaction-overlay preview ${piece.fill} snapped`} style={{ ...placed(piece, zoom, pageHeight), pointerEvents: 'none' }} />)}
    {snapped && <div className="redaction-drawn"style={{ ...placed(drawn, zoom, pageHeight), pointerEvents: 'none' }} />}
    {note && <span className="redaction-snap-note" aria-hidden="true" style={{ left: area.left, top: area.top }}>{note}</span>}
  </>
}

function OriginalCanvas({ pdf, pageNumber, zoom }: { pdf: PdfHandle; pageNumber: number; zoom: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    if (canvasRef.current) void pdf.renderPage(pageNumber, canvasRef.current, zoom, controller.signal).then(() => setFailed(false)).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [pdf, pageNumber, zoom])
  return <canvas ref={canvasRef} className="original-canvas" hidden={failed} aria-hidden="true" />
}
