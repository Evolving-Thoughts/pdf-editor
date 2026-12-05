import type { SearchHit } from '../core/search'
import { RedactionView } from './RedactionView'
import { createRedaction,replaceRedactions,type Redaction } from '../core/redactions'
import type { NativeWidget } from '../core/forms'
import { NativeFormLayer } from './NativeFormLayer'
import { useEffect, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react'
import { resolvedOverlayClips } from '../core/overlayClipping'
import { addOverlay, replaceOverlays } from '../core/commands'
import { eraseStrokes, strokeToSvgPath } from '../core/drawing'
import type { EditorStore } from '../core/editorStore'
import { createId, isComment, isImage, isShape, isStroke, type Overlay, type StrokePoint } from '../core/model'
import { createComment } from '../core/comments'
import { createSymbolBox, createTextbox, DEFAULT_TEXT_STYLE, type TextStyle } from '../core/textboxes'
import { CommentView } from './CommentView'
import type { PageSize, PdfHandle } from '../core/pdf/loadPdf'
import { ImageView } from './ImageView'
import { createShape, MARKER_OPACITY, shapeToSvgPath, type ShapeStyle } from '../core/shapes'
import { ShapeView } from './ShapeView'
import { isShapeTool } from './tools'
import { TextboxView } from './TextboxView'
import type { Tool } from './tools'
import type { Box } from '../core/foil'
import { Icon } from './Icon'
import { placeSignature, type Signature } from '../core/signature'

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
  symbol: string
  overlays: Overlay[]
  store: EditorStore
  selectedId: string | null
  onSelect: Dispatch<SetStateAction<string | null>>
  strokeColor?: string
  strokeWidth?: number
  onImageDrop: (file: File, pageIndex: number, point: StrokePoint) => void
  onPlaceStamp?: (pageId: string, point: StrokePoint, page: PageSize) => void
  /** A ready signature lands where the page is clicked. */
  onPlaceSignature?: (pageId: string, point: StrokePoint, page: PageSize) => void
  /** The ready signature: it follows the pointer over the page, faint, where a click would set it. */
  readySignature?: Signature | null
  shapeStyle: ShapeStyle
  markerStyle: ShapeStyle
  eraserRadius?: number
  /** Settings for the next new textbox. */
  textStyle?: TextStyle
  onTextStyle?: (style: TextStyle) => void
  /** Reading-order numbers of the document's comments. */
  commentNumbers?: ReadonlyMap<string, number>
  /** „Folie abheben“: edits fade away and the page is only looked at. */
  lifted?: boolean
  /** While lifted: the page's text before it was changed, drawn over the current page. */
  original?: { pdf: PdfHandle; pageNumber: number }
  /** Edits lie on this page: it gets the foil's edge. */
  onFoil?: boolean
  /** Areas of signatures and drawings, for their foil edge (page points, y upwards). */
  inkBounds?: Box[]
  /** The active tool can set its object by Enter: the page takes the focus and says so. */
  placeHint?: string
  /** Marks the selected text for redaction; absent while that is not possible. */
  onRedactSelection?: () => void
  /** Touch: where the ready signature rests until a tap sets it (page points), since no pointer moves over the page. */
  restingGhost?: StrokePoint
}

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
}

export function PageView({
  searchHits = [], activeSearchHit, redactionFill = 'black', nativeWidgets = [], highlightFields = false, onFormError,
  pdf, readOnly = false, pageIndex, pageId, zoom, tool, symbol, overlays, store, selectedId, onSelect,
  shapeStyle, markerStyle, onImageDrop, onPlaceStamp, onPlaceSignature, readySignature = null, strokeColor = '#111111', strokeWidth = 3, eraserRadius = 8,
  textStyle = DEFAULT_TEXT_STYLE, onTextStyle, commentNumbers, lifted = false, original, onFoil = false, inkBounds = [], placeHint, onRedactSelection, restingGhost,
}: PageViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const textLayerRef = useRef<HTMLDivElement>(null)
  const textPointerRef = useRef<{ x: number; y: number } | null>(null)
  const [hasText, setHasText] = useState<{ pdf: PdfHandle; pageIndex: number; value: boolean } | null>(null)
  const [noTextHint, setNoTextHint] = useState(false)
  const selectableText = !readOnly && tool === 'select'
  const pageHasNoText = hasText?.pdf === pdf && hasText.pageIndex === pageIndex && !hasText.value
  const [pageSize, setPageSize] = useState<PageSize | null>(null)
  const [renderError, setRenderError] = useState<{ pdf: PdfHandle; pageIndex: number; zoom: number; message: string } | null>(null)
  const gestureRef = useRef<DrawingGesture | null>(null)
  const [preview, setPreview] = useState<DrawingGesture | null>(null)
  const previewPoints = preview && preview.pdf === pdf && preview.tool === tool && preview.zoom === zoom && preview.version === store.getVersion()
    ? preview.points : []
  const [ghostAt, setGhostAt] = useState<StrokePoint | null>(null)
  const ghostPoint = ghostAt ?? restingGhost
  const ghost = tool === 'signature' && readySignature && ghostPoint && pageSize ? placeSignature(readySignature, pageId, ghostPoint, pageSize, 'ghost') : null
  const drawing = tool === 'redact' || tool === 'pen' || tool === 'eraser' || isShapeTool(tool)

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
      if (!cancelled) setRenderError({ pdf, pageIndex, zoom, message: error instanceof Error ? error.message : 'Die Seite konnte nicht angezeigt werden.' })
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

  // „Auswahl schwärzen“ sits at the end of a text selection that ends on this page, right after the text in tab order.
  const [selectionEnd, setSelectionEnd] = useState<{ left: number; top: number } | null>(null)
  const canRedactSelection = selectableText && !!onRedactSelection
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
      setSelectionEnd({ left: Math.min(page.width - 4, Math.max(180, last.right - page.left)), top: below < room ? below : Math.max(0, last.top - page.top - 50) })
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
    // Popovers (e.g. a comment's „Fertig“) are portals: their presses reach this handler through React, not through the page.
    if (!event.currentTarget.contains(event.target as Node)) return
    if (!event.isPrimary || event.button !== 0 || gestureRef.current) return
    if ((event.target as HTMLElement).closest('.textbox, .image-overlay, .shape-overlay, .native-widget, .redaction-overlay, .comment-pin, .selection-redact')) return
    if (tool === 'select') {
      onSelect(null)
      return
    }
    // Text and symbol tools create their respective box at the click position.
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
        width: strokeWidth, radius: eraserRadius,
        points: [pointFrom(event.clientX, event.clientY)],
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      setPreview({ ...gestureRef.current, points: [...gestureRef.current.points] })
      return
    }
    if (tool === 'stamp') {
      onPlaceStamp?.(pageId, pointFrom(event.clientX, event.clientY), pageSize)
      return
    }
    if (tool === 'signature') {
      onPlaceSignature?.(pageId, pointFrom(event.clientX, event.clientY), pageSize)
      return
    }
    const point = { x: cssX / zoom, y: pageSize.height - cssY / zoom }
    if (tool === 'comment') {
      const comment = createComment(pageId, point, pageSize)
      store.dispatch(addOverlay(comment))
      onSelect(comment.id)
      return
    }
    const box = tool === 'symbol' ? createSymbolBox(pageId, point, symbol) : createTextbox(pageId, point, textStyle)
    store.dispatch(addOverlay(box))
    onSelect(box.id)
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
      store.dispatch(addOverlay({
        id: createId(), pageId, points: gesture.points, color: gesture.color, width: gesture.width,
      }))
    } else if (gesture.tool === 'redact') {
      const mark = createRedaction(pageId,gesture.points[0],gesture.points.at(-1)!,pageSize!,redactionFill)
      if(mark){store.dispatch(replaceRedactions(store.state,[...(store.state.redactions??[]),mark]));onSelect(mark.id)}
    } else if (isShapeTool(gesture.tool)) {
      const shape = createShape(gesture.tool, gesture.points, pageId, gesture.style)
      if (shape) { store.dispatch(addOverlay(shape)); onSelect(shape.id) }
    } else {
      const before = store.state.overlays
      const after = eraseStrokes(before, pageId, gesture.points, gesture.radius)
      if (after !== before) store.dispatch(replaceOverlays(before, after))
    }
  }

  const redactionPreview = tool==='redact'&&previewPoints.length?createRedaction(pageId,previewPoints[0],previewPoints.at(-1)!,pageSize!,redactionFill):null
  const shapePreview = isShapeTool(tool) && previewPoints.length > 0 ? createShape(tool, previewPoints, pageId, preview!.style) : null
  return (
    <div
      className={`page${lifted ? ' lifted' : ''}${tool==='redact'?' redact-tool':''}${tool === 'text' ? ' text-tool' : ''}${tool === 'comment' ? ' comment-tool' : ''}${tool === 'symbol' || tool === 'stamp' || tool === 'signature' ? ' symbol-tool' : ''}${drawing ? ' drawing-tool' : ''}`}
      ref={wrapperRef}
      data-page-index={pageIndex}
      data-foil={onFoil || undefined}
      inert={readOnly}
      {...(placeHint && !readOnly ? { tabIndex: 0, role: 'group', 'aria-label': `Seite ${pageIndex + 1}`, 'aria-description': placeHint } : {})}
      style={{pointerEvents: readOnly ? 'none' : undefined, overflow: store.state.pages?.[pageIndex]?.cropped ? 'hidden' : undefined}}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
      onDrop={event => {
        event.preventDefault()
        const file = event.dataTransfer.files[0]
        if (file && (file.type==='application/pdf' || /\.pdf$/i.test(file.name))) return
        if (!readOnly && file && pageSize) onImageDrop(file, pageIndex, pointFrom(event.clientX, event.clientY))
      }}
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
        aria-label={pageHasNoText ? `Seite ${pageIndex + 1}: keine Textebene` : `Text von Seite ${pageIndex + 1}, markierbar`}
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
      {canRedactSelection && selectionEnd && <button type="button" className="selection-redact" style={{ left: selectionEnd.left, top: selectionEnd.top }}
        onPointerDown={event => event.preventDefault()} onMouseDown={event => event.preventDefault()} onClick={onRedactSelection}>
        <Icon name="redact" size={18} />Auswahl schwärzen
      </button>}
      {selectableText && pageHasNoText && noTextHint && <p role="status" className="page-no-text">Diese Seite hat keine Textebene. Text lässt sich hier nicht markieren.</p>}
      {renderError?.pdf === pdf && renderError.pageIndex === pageIndex && renderError.zoom === zoom && <p role="alert">{renderError.message}</p>}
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
            </svg>
          ) : isImage(overlay) ? (
            <ImageView key={overlay.id} image={overlay} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} tool={tool} store={store} onSelect={onSelect} />
          ) : isShape(overlay) ? (
            <ShapeView key={overlay.id} shape={overlay} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} tool={tool} store={store} onSelect={onSelect} />
          ) : isComment(overlay) ? (
            <CommentView key={overlay.id} comment={overlay} number={commentNumbers?.get(overlay.id) ?? 0} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} tool={tool} store={store} onSelect={onSelect} />
          ) : (
            <TextboxView key={overlay.id} box={overlay} zoom={zoom} pageSize={pageSize}
              selected={overlay.id === selectedId} tool={tool} store={store} onSelect={onSelect} onStyle={onTextStyle} />
          )
            return resolvedOverlayClips(overlay).reduceRight<ReactNode>((child, polygon, clipIndex) => (
              <div key={`${overlay.id}-clip-${clipIndex}`} className="overlay-clip" style={{ clipPath: `polygon(${polygon.map(p => `${p.x * zoom}px ${(pageSize.height - p.y) * zoom}px`).join(',')})` }}>{child}</div>
            ), element)
          })}
      {pageSize && inkBounds.length > 0 && <svg className="foil-edges" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
        {inkBounds.map((box, index) => <rect key={index} className="foil-edge" x={box.x - 3} y={pageSize.height - box.y - box.height - 3} width={box.width + 6} height={box.height + 6} rx="2" />)}
      </svg>}
      {pageSize && previewPoints.length > 0 && tool!=='redact' && !isShapeTool(tool) && (
        <svg className="stroke-layer" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
          <path className="stroke-preview" d={strokeToSvgPath(previewPoints, pageSize.height)} fill="none"
            stroke={tool === 'eraser' ? '#2783de' : preview?.color}
            strokeWidth={tool === 'eraser' ? (preview?.radius ?? eraserRadius) * 2 : preview?.width}
            opacity={tool === 'eraser' ? 0.25 : 1} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {pageSize && (store.state.redactions??[]).filter(mark=>mark.pageId===pageId).map(mark=><RedactionView key={mark.id} mark={mark} zoom={zoom} pageSize={pageSize} selected={selectedId===mark.id} tool={tool} store={store} onSelect={onSelect} readOnly={readOnly}/>)}
      {ghost && pageSize && <svg className="signature-ghost" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true">
        <g transform={`translate(${ghost.x},${pageSize.height - ghost.y - ghost.height})`}>
          <rect width={ghost.width} height={ghost.height} rx="2" />
          <path d={shapeToSvgPath(ghost)} fill={ghost.fill ?? 'none'} stroke={ghost.strokeColor ?? 'none'} strokeWidth={ghost.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>}
      {pageSize && redactionPreview && <div className={`redaction-overlay preview ${redactionPreview.fill}`} style={{left:redactionPreview.x*zoom,top:(pageSize.height-redactionPreview.y-redactionPreview.height)*zoom,width:redactionPreview.width*zoom,height:redactionPreview.height*zoom,pointerEvents:'none'}}/>}
      {pageSize && shapePreview && <svg className="stroke-layer" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true"
        style={tool === 'marker' ? {mixBlendMode:'multiply'} : undefined}>
        <g transform={`translate(${shapePreview.x},${pageSize.height-shapePreview.y-shapePreview.height})`}>
          <path className="shape-preview" d={shapeToSvgPath(shapePreview)} fill={shapePreview.fill ?? 'none'} stroke={shapePreview.strokeColor ?? 'none'}
            strokeWidth={shapePreview.strokeWidth} strokeLinecap="round" strokeLinejoin="round" opacity={tool === 'marker' ? MARKER_OPACITY : 1} />
        </g>
      </svg>}
    </div>
  )
}

/** Its own canvas, so the current page's canvas keeps its picture and two documents never draw on one canvas. */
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
