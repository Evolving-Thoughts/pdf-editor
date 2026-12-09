import { chosenWord } from './usePageSelection'
import { useRef, useState } from 'react'
import type { ImageChanges } from '../core/commands'
import { usePageObjects, useSettle } from './carryDrag'
import type { EditorStore } from '../core/editorStore'
import { imageGeometry, mmToPts, moveImage, ptsToMm, resizeImage, rotateImage, setImageSize, type Bounds, type Corner } from '../core/images/geometry'
import type { ImageOverlay } from '../core/model'
import { pointerAngle } from '../core/overlayGesture'
import type { GestureStep } from '../core/objectDrag'
import type { Tool } from './tools'
import { useObjectDrag } from './useObjectDrag'
import { FloatingBar } from './FloatingBar'
import { ObjectGrips, RotationIcon } from './ObjectGrips'
import { PageMoveButton } from './PageMoveButton'
import { pageRectToScreen } from '../core/viewport'
import { boxStyle, pageRectOf } from '../core/rects'
import { t } from '../i18n'

interface Props {
  image: ImageOverlay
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
  before: ImageChanges
  corner?: Corner
  rotating: boolean
  center: { x: number; y: number }
  startAngle: number
}

export function ImageView({ image, zoom, pageSize, selected, grouped = false, tool, store, onSelect }: Props) {
  const anchor = useRef<HTMLDivElement>(null)
  const objects = usePageObjects(), settle = useSettle()
  const active = selected && tool === 'select'
  /** A stamp just set stays chosen while its tool goes on (E1): outlined and focused for the arrow keys, its grips wait for „Auswählen“. */
  const chosen = active || (selected && tool === 'stamp')
  const change = (next: ImageChanges) => objects.reshape(image.id, next)
  const nextGeometry = ({ data, dx, dy, sample }: GestureStep<Gesture>) => {
    if (data.rotating) return rotateImage(data.before, (data.before.rotation ?? 0) + pointerAngle(data.center, sample) - data.startAngle, pageSize, sample.shiftKey)
    return data.corner ? resizeImage(data.before, data.corner, dx, dy, pageSize) : moveImage(data.before, dx, dy, pageSize)
  }
  const gesture = useObjectDrag<Gesture, ImageChanges>({
    id: image.id, scene: () => ({ zoom, version: store.getVersion(), tool, active }), next: nextGeometry,
    commit: (next, { data, dx, dy }) => data.rotating ? change(next) : data.corner ? objects.resize(image.id, data.corner, { dx, dy }, 'drag') : objects.move([image.id], { dx, dy }),
    carry: data => data.corner || data.rotating ? null : [image.id],
  })
  const geometry = gesture.shown ?? imageGeometry(image)
  const onImagePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    const corner = event.currentTarget.dataset.corner as Corner | undefined
    const rotating = event.currentTarget.dataset.rotate === 'true'
    if (tool !== 'select') return
    const rect = anchor.current!.getBoundingClientRect()
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    if (!gesture.begin(event, { before: imageGeometry(image), corner, rotating, center, startAngle: pointerAngle(center, event) })) return
    onSelect(image.id)
    ;(corner || rotating ? event.currentTarget : anchor.current)?.focus({ preventScroll: true })
  }
  return (
    <div ref={anchor} className={`image-overlay${chosen ? ' selected' : ''}`} tabIndex={tool === 'select' || chosen ? 0 : -1}
      role="group" aria-label={t.objects.image.named(image.name)} data-image-id={image.id} aria-description={grouped ? chosenWord() : undefined} data-grouped={grouped || undefined}
      style={{ ...boxStyle(pageRectToScreen(pageRectOf(geometry), pageSize.height, zoom)), transform: `rotate(${geometry.rotation ?? 0}deg)` }}
      onFocus={() => { if (tool === 'select') onSelect(image.id) }}
      onPointerDown={onImagePointerDown} {...gesture.pointer}>
      <img src={image.dataUrl} alt={image.name} draggable={false} />
      {active && <ObjectGrips corners={corner => t.objects.image.scale(t.objects.corners[corner])} rotate={t.objects.image.rotate}
        onPointerDown={onImagePointerDown} onCorner={(corner, step) => objects.resize(image.id, corner, step, 'keys')}
        onTurn={turn => objects.reshape(image.id, rotateImage(imageGeometry(image), (image.rotation ?? 0) + turn, pageSize), 'rotate')} />}
      {active && <ImageOptions image={image} geometry={geometry} anchor={anchor} pageSize={pageSize}
        onChange={change} onDelete={() => settle(objects.remove([image.id]))} />}
    </div>
  )
}

/** The picture's bar (V4): the shared floating bar, docked on phones, clear of the turning grip. */
function ImageOptions({ image, geometry, anchor, pageSize, onChange, onDelete }: {
  image: ImageOverlay; geometry: ImageChanges; anchor: React.RefObject<HTMLDivElement | null>; pageSize: Bounds
  onChange: (next: ImageChanges) => void; onDelete: () => void
}) {
  /** Enter or Esc in a field goes back to the image, where the arrow keys move it (T28.1). */
  const backToImage = () => anchor.current?.focus({ preventScroll: true })
  return <FloatingBar anchor={anchor} className="image-options" label={t.objects.image.options(image.name)} dock>
      {(['width', 'height'] as const).map(dimension => <ImageNumberInput key={dimension}
        label={dimension === 'width' ? t.objects.image.width : t.objects.image.height} unit="mm" min={0.1} value={ptsToMm(geometry[dimension])}
        onCommit={value => onChange(setImageSize(imageGeometry(image), dimension, mmToPts(value), pageSize))} onDone={backToImage} />)}
      <ImageNumberInput label={t.objects.image.angle} unit="°" value={geometry.rotation ?? 0}
        onCommit={value => onChange(rotateImage(imageGeometry(image), value, pageSize))} onDone={backToImage} />
      <div className="image-actions">
      <button type="button" aria-label={t.objects.image.keepRatio} data-tip={t.objects.image.keepRatio}
        aria-pressed={image.lockAspectRatio} onClick={() => onChange({ ...imageGeometry(image), lockAspectRatio: !image.lockAspectRatio })}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
          <path d="m 10 14 4 -4 M 8 16 l -1 1 a 4 4 0 0 1 -6 -6 l 5 -5 a 4 4 0 0 1 6 0 M 16 8 l 1 -1 a 4 4 0 0 1 6 6 l -5 5 a 4 4 0 0 1 -6 0" />
        </svg>
      </button>
      <button type="button" aria-label={t.objects.rotateLeft} data-tip={t.objects.rotateLeft}
        onClick={() => onChange(rotateImage(imageGeometry(image), (image.rotation ?? 0) - 90, pageSize))}>
        <RotationIcon />
      </button>
      <button type="button" aria-label={t.objects.rotateRight} data-tip={t.objects.rotateRight}
        onClick={() => onChange(rotateImage(imageGeometry(image), (image.rotation ?? 0) + 90, pageSize))}>
        <RotationIcon clockwise />
      </button>
      <PageMoveButton ids={[image.id]} />
      <button type="button" aria-label={t.objects.image.delete} data-tip={t.objects.image.deleteTip} onClick={onDelete}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M 4 6 h 16 M 9 6 V 3 h 6 v 3 M 6 6 l 1 15 h 10 l 1 -15 M 10 10 v 7 M 14 10 v 7" />
        </svg>
      </button>
      </div>
    </FloatingBar>
}

function ImageNumberInput({ label, unit, min, value, onCommit, onDone }: { label: string; unit: 'mm' | '°'; min?: number; value: number; onCommit: (value: number) => void; onDone: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)
  return <label>{label} · {unit}
    <input ref={input} type="number" min={min} step="0.1" aria-label={t.objects.image.inUnit(label, unit)}
      value={editing ?? value.toFixed(1)}
      onFocus={event => { cancelled.current = false; setEditing(event.currentTarget.value) }}
      onChange={event => setEditing(event.currentTarget.value)}
      onBlur={() => {
        if (!cancelled.current && editing !== null && editing.trim() !== '') onCommit(Number(editing))
        setEditing(null)
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); input.current?.blur(); onDone() }
        if (event.key === 'Escape') { event.preventDefault(); cancelled.current = true; setEditing(null); input.current?.blur(); onDone() }
      }} />
  </label>
}
