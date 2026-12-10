import { chosenWord } from './usePageSelection'
import { useRef } from 'react'
import { usePageObjects, useSettle } from './carryDrag'
import type { EditorStore } from '../core/editorStore'
import type { Bounds, Corner } from '../core/images/geometry'
import {
  MARKER_OPACITY,
  shapeGeometry,
  moveShape,
  resizeShape,
  rotateShape,
  setShapeEndpoint,
  shapeWorldPoints,
  shapeToSvgPath,
  type ShapeChanges,
} from '../core/shapes'
import { strokeToSvgPath } from '../core/drawing'
import { shapeName } from '../core/foil'
import type { ShapeOverlay } from '../core/model'
import { pointerAngle } from '../core/overlayGesture'
import type { GestureStep } from '../core/objectDrag'
import type { Tool } from './tools'
import { useObjectDrag } from './useObjectDrag'
import { FloatingBar } from './FloatingBar'
import { Icon } from './Icon'
import { ObjectGrips } from './ObjectGrips'
import { PageMoveButton } from './PageMoveButton'
import { pageRectToScreen } from '../core/viewport'
import { boxStyle, pageRectOf } from '../core/rects'
import { t } from '../i18n'

interface Props {
  shape: ShapeOverlay
  zoom: number
  pageSize: Bounds
  selected: boolean
  /** Part of a selected group (T26.16): marked, but without its own handles and bar. */
  grouped?: boolean
  tool: Tool
  store: EditorStore
  onSelect: (id: string | null) => void
}
interface Gesture {
  before: ShapeChanges
  endpoint?: 'start' | 'end'
  corner?: Corner
  rotating: boolean
  center: { x: number; y: number }
  startAngle: number
}

export function ShapeView({ shape, zoom, pageSize, selected, grouped = false, tool, store, onSelect }: Props) {
  const anchor = useRef<HTMLDivElement>(null)
  const objects = usePageObjects(), settle = useSettle()
  const active = selected && (tool === 'select' || tool === shape.shape)
  // A signature keeps its proportions; it is named for what it is.
  const signature = shape.shape === 'signature'
  const change = (next: ShapeChanges) => objects.reshape(shape.id, next)
  const nextGeometry = ({ data, dx, dy, sample }: GestureStep<Gesture>) => {
    if (data.rotating)
      return rotateShape(
        data.before,
        (data.before.rotation ?? 0) + pointerAngle(data.center, sample) - data.startAngle,
        pageSize,
        sample.shiftKey,
      )
    if (data.endpoint) {
      const initial = shapeWorldPoints(shape)[data.endpoint === 'start' ? 0 : 1]
      return setShapeEndpoint(shape, data.endpoint, { x: initial.x + dx, y: initial.y + dy }, pageSize)
    }
    return data.corner
      ? resizeShape(data.before, data.corner, dx, dy, pageSize, signature)
      : moveShape(data.before, dx, dy, pageSize)
  }
  const gesture = useObjectDrag<Gesture, ShapeChanges>({
    id: shape.id,
    scene: () => ({ zoom, version: store.getVersion(), tool, active }),
    next: nextGeometry,
    commit: (next, { data, dx, dy }) => data.rotating || data.endpoint ? change(next)
      : data.corner ? objects.resize(shape.id, data.corner, { dx, dy }, 'drag') : objects.move([shape.id], { dx, dy }),
    carry: data => data.corner || data.endpoint || data.rotating ? null : [shape.id],
  })
  const geometry = gesture.shown ?? shapeGeometry(shape)
  const onShapePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    const corner = event.currentTarget.dataset.corner as Corner | undefined
    const endpoint = event.currentTarget.dataset.endpoint as 'start' | 'end' | undefined
    const rotating = event.currentTarget.dataset.rotate === 'true'
    // Creation stays active on the page; only explicit grips edit the selected source.
    if (tool !== 'select' && !(active && (corner || endpoint || rotating))) return
    const rect = anchor.current!.getBoundingClientRect()
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    if (!gesture.begin(event, { before: shapeGeometry(shape), corner, endpoint, rotating, center, startAngle: pointerAngle(center, event) })) return
    onSelect(shape.id)
    ;(corner || endpoint || rotating ? event.currentTarget : anchor.current)?.focus({ preventScroll: true })
  }
  const display = { ...shape, ...geometry }
  const line = shape.shape === 'line' || shape.shape === 'arrow'
  return (
    <>
      {shape.shape === 'marker' && (
        <svg
          className="stroke-layer"
          viewBox={`0 0 ${pageSize.width} ${pageSize.height}`}
          aria-hidden="true"
          style={{ mixBlendMode: 'multiply' }}
        >
          <path
            d={strokeToSvgPath(shapeWorldPoints(display), pageSize.height)}
            fill="none"
            stroke={shape.strokeColor ?? 'none'}
            strokeWidth={shape.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={MARKER_OPACITY}
          />
        </svg>
      )}
      <div
        ref={anchor}
        className={`shape-overlay${active ? ' selected' : ''}`}
        tabIndex={tool === 'select' ? 0 : -1}
        role="group"
        aria-label={shapeName(shape.shape)}
        data-shape-id={shape.id}
        aria-description={grouped ? chosenWord() : undefined}
        data-grouped={grouped || undefined}
        style={{
          ...boxStyle(pageRectToScreen(pageRectOf(geometry), pageSize.height, zoom)),
          transform: `rotate(${geometry.rotation ?? 0}deg)`,
        }}
        onFocus={() => {
          if (tool === 'select' && !grouped) onSelect(shape.id)
        }}
        onPointerDown={onShapePointerDown}
        {...gesture.pointer}
      >
        {shape.shape !== 'marker' && (
          <svg
            className="shape-vector"
            width={Math.max(1, geometry.width * zoom)}
            height={Math.max(1, geometry.height * zoom)}
            overflow="visible"
            aria-hidden="true"
          >
            <g transform={`scale(${zoom})`}>
              <path
                d={shapeToSvgPath(display)}
                fill={shape.fill ?? 'none'}
                stroke={shape.strokeColor ?? 'none'}
                strokeWidth={shape.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {line && (
                <path
                  className="shape-hit"
                  d={shapeToSvgPath(display)}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={Math.max(16, shape.strokeWidth)}
                />
              )}
            </g>
          </svg>
        )}
        {active && <ObjectGrips
          corners={line ? undefined : corner => t.objects.shape.scale(signature, t.objects.corners[corner])}
          ends={line ? {
            label: first => t.objects.shape.endpoint(first),
            place: end => {
              const first = end === 'start', right = first ? geometry.flipX : !geometry.flipX, top = first ? geometry.flipY : !geometry.flipY
              return { left: (right ? geometry.width * zoom : 0) - 22, top: (top ? 0 : geometry.height * zoom) - 22 }
            },
          } : undefined}
          rotate={t.objects.shape.rotate(signature)}
          onPointerDown={onShapePointerDown}
          onCorner={(corner, step) => objects.resize(shape.id, corner, step, 'keys')}
          onEnd={(end, step) => {
            const point = shapeWorldPoints(shape)[end === 'start' ? 0 : 1]
            objects.reshape(shape.id, setShapeEndpoint(shape, end, { x: point.x + step.dx, y: point.y + step.dy }, pageSize), `endpoint:${end}`)
          }}
          onTurn={turn => objects.reshape(shape.id, rotateShape(shapeGeometry(shape), (shape.rotation ?? 0) + turn, pageSize), 'rotate')} />}
        {active && signature && !grouped && (
          <FloatingBar anchor={anchor} className="minibar signature-bar" label={t.objects.signature.title}>
            <PageMoveButton ids={[shape.id]} />
            <button type="button" aria-label={t.objects.signature.delete} data-tip={t.objects.signature.delete}
              onClick={() => settle(objects.remove([shape.id]))}><Icon name="trash" size={18} /></button>
          </FloatingBar>
        )}
      </div>
    </>
  )
}
