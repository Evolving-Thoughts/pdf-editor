import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { removeOverlay, replaceOverlays, updateOverlay } from '../core/commands'
import type { EditorStore } from '../core/editorStore'
import type { ShapeKind, ShapeOverlay } from '../core/model'
import { shapeGeometry, rotateShape, type ShapeChanges, type ShapeStyle } from '../core/shapes'
import type { Bounds } from '../core/images/geometry'
import { RotationIcon } from './ImageView'
import { BarGrip } from './BarGrip'
import { Icon } from './Icon'
import { FillSwatch, StrokeSwatch, StylePicker, WidthSwatch, type Choice } from './StylePicker'
import { usePopoverPlace } from './usePopoverPlace'
import { useDismiss } from './useDismiss'
import { useMovableBar } from './useMovableBar'
import { SHAPE_TOOLS } from './tools'
import { stroke, widths } from './shapeChoices'
import { objectElement } from './focusPlace'
import { PageMoveButton } from './PageMoveButton'
import { t } from '../i18n'

export type DrawnShapeKind = Exclude<ShapeKind, 'signature'>

/**
 * What the shape bar edits. With a shape tool chosen it is there before the first shape (T24.3): it docks right away,
 * so the page does not move under the shape being drawn, and its choices are the style of the next shape.
 */
export type ShapeBarSubject =
  /** A selected shape; every change is one command on the stack. */
  | { kind: 'shape'; shape: ShapeOverlay; pageSize: Bounds
    /** The other shapes of the same kind chosen with it (the lines of one Textmarker): a style reaches all of them. */
    others?: readonly ShapeOverlay[] }
  /** No shape selected: the style the next shape of this tool gets (a setting, not a document change). */
  | { kind: 'next'; tool: DrawnShapeKind; style: ShapeStyle }

/** At most one popover of the bar is open. */
type ShapePopover = 'fill' | 'stroke' | 'width' | 'more'

/** The drawing bar's forms (see app.css): beside the page always as the narrow column, the same with and without the panel (T26.13), else docked at the top. */
const SHAPE_FORMS = { wide: 254, compact: 112, dockWhenCrowded: true, prefer: 'compact' } as const
const fills = (): Choice<string | null>[] => [
  { value: null, label: t.objects.shape.noFill },
  { value: '#ffffff', label: t.objects.colors.white },
  { value: '#ffe34d', label: t.objects.colors.yellow },
  { value: '#2455c7', label: t.objects.colors.blue },
]
const markers = (): Choice<string | null>[] => [
  { value: '#ffe34d', label: t.objects.colors.yellow },
  { value: '#70d99a', label: t.objects.colors.green },
  { value: '#ff88bd', label: t.objects.colors.pink },
]

export function ShapeToolbar({
  workspaceRef,
  subject,
  store,
  onSelect,
  onStyle,
}: {
  workspaceRef: RefObject<HTMLDivElement | null>
  subject: ShapeBarSubject
  store: EditorStore
  onSelect: (id: string | null) => void
  /** The style the next shape of this kind takes over. */
  onStyle: (kind: DrawnShapeKind, style: ShapeStyle) => void
}) {
  const shape = subject.kind === 'shape' ? subject.shape : null
  const others = subject.kind === 'shape' ? subject.others ?? [] : []
  const { kind, style }: { kind: DrawnShapeKind; style: ShapeStyle } = subject.kind === 'shape'
    ? { kind: subject.shape.shape as DrawnShapeKind, style: { fill: subject.shape.fill, strokeColor: subject.shape.strokeColor, strokeWidth: subject.shape.strokeWidth } }
    : { kind: subject.tool, style: subject.style }
  const marker = kind === 'marker',
    closed = kind === 'rect' || kind === 'ellipse'
  const commit = (next: ShapeChanges) => {
    if (!shape) return
    const before = shapeGeometry(shape)
    if (JSON.stringify(before) !== JSON.stringify(next)) store.dispatch(updateOverlay(shape.id, before, next))
  }
  const restyle = (change: Partial<ShapeStyle>) => {
    const next = { ...style, ...change }
    if (shape && others.length) {
      const chosen = new Set([shape.id, ...others.map(other => other.id)]), before = store.state.overlays
      store.dispatch(replaceOverlays(before, before.map(overlay => chosen.has(overlay.id) ? { ...overlay, ...change } as typeof overlay : overlay)))
    } else if (shape) commit({ ...shapeGeometry(shape), ...change })
    onStyle(kind, next)
  }
  const { barRef, position, docked, compact, grip, reset } = useMovableBar(workspaceRef, SHAPE_FORMS)
  const [popover, setPopover] = useState<ShapePopover | null>(null)
  const optionsRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setPopover(null), [])
  useDismiss(popover !== null, optionsRef, close)
  // Docked over a selected shape (select tool, crowded desktop) the bar pushes the page down: keep the shape in view.
  const shapeId = shape?.id
  useEffect(() => {
    if (!docked || !shapeId) return
    const frame = requestAnimationFrame(() => objectElement(shapeId)?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [docked, shapeId])
  const text = t.objects.shape
  const widthName = text.widthName(marker)
  const picker = (id: ShapePopover) => ({
    open: popover === id,
    onToggle: () => setPopover((current) => (current === id ? null : id)),
    onClose: close,
  })
  const toolLabel = SHAPE_TOOLS.find((option) => option.tool === kind)?.label ?? text.fallback

  return (
    <div
      ref={barRef}
      className="drawing-toolbar shape-toolbar"
      role="group"
      aria-label={text.options}
      aria-description={shape ? undefined : text.nextShapeNamed(toolLabel)}
      data-dock={docked ? 'top' : undefined}
      data-compact={compact || undefined}
      data-subject={subject.kind}
      style={{ left: position.x, top: position.y }}
    >
      <BarGrip label={text.moveBar} handlers={grip} />
      <div
        ref={optionsRef}
        className="drawing-options shape-options"
        onKeyDown={(event) => {
          if (event.key.startsWith('Arrow')) event.stopPropagation()
        }}
      >
        <span className="drawing-label" title={shape ? undefined : text.nextShape}>
          {toolLabel}:
        </span>
        {closed && (
          <StylePicker
            {...picker('fill')}
            name={text.fill}
            options={fills()}
            value={style.fill}
            itemName={(option) => text.fillItem(option.label)}
            swatch={(value) => <FillSwatch value={value} />}
            onPick={(fill) => restyle({ fill })}
          />
        )}
        <StylePicker
          {...picker('stroke')}
          name={marker ? text.color : text.stroke}
          options={marker ? markers() : stroke()}
          value={style.strokeColor}
          itemName={(option) => text.colorItem(marker, option.label)}
          swatch={(value) => (marker ? <FillSwatch value={value} round /> : <StrokeSwatch value={value} />)}
          onPick={(strokeColor) => restyle({ strokeColor })}
        />
        <StylePicker
          {...picker('width')}
          name={widthName}
          caption={text.widthCaption(marker)}
          options={widths(marker)}
          value={style.strokeWidth}
          itemName={(option) => text.widthItem(marker, option.value)}
          swatch={(value) => <WidthSwatch width={marker ? value / 3 : value} />}
          onPick={(strokeWidth) => restyle({ strokeWidth })}
        />
        <MorePopover {...picker('more')}>
          {shape && subject.kind === 'shape' && !others.length && (
            <div className="shape-row shape-angle">
              <span>{text.angle}</span>
              <AngleInput
                value={shape.rotation}
                onCommit={(angle) => commit(rotateShape(shapeGeometry(shape), angle, subject.pageSize))}
              />
              <button
                type="button"
                aria-label={text.rotateLeft}
                data-tip={t.objects.rotateLeft}
                onClick={() => commit(rotateShape(shapeGeometry(shape), shape.rotation - 90, subject.pageSize))}
              >
                <RotationIcon />
              </button>
              <button
                type="button"
                aria-label={text.rotateRight}
                data-tip={t.objects.rotateRight}
                onClick={() => commit(rotateShape(shapeGeometry(shape), shape.rotation + 90, subject.pageSize))}
              >
                <RotationIcon clockwise />
              </button>
            </div>
          )}
          <button type="button" className="shape-reset" aria-label={text.resetBar} onClick={() => { reset(); close() }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M 4 10 A 8 8 0 1 1 5 17 M 4 4 V 10 H 10" />
            </svg>
            {text.barHome}
          </button>
        </MorePopover>
      </div>
      {shape && shape.shape !== 'marker' && <PageMoveButton ids={[shape.id, ...others.map(other => other.id)]} layer="overlay" className="shape-carry" />}
      {shape && (
        <button
          type="button"
          className="drawing-clear shape-delete"
          onClick={() => {
            if (others.length) {
              const chosen = new Set([shape.id, ...others.map(other => other.id)]), before = store.state.overlays
              store.dispatch(replaceOverlays(before, before.filter(overlay => !chosen.has(overlay.id))))
            } else store.dispatch(removeOverlay(shape))
            onSelect(null)
          }}
        >
          <Icon name="trash" size={16} />
          <span className="drawing-clear-label">{text.delete}</span>
        </button>
      )}
    </div>
  )
}

const FOCUSABLE = 'button:not(:disabled), input'
/** „Mehr“: the angle and the rarer actions. Tab walks it, arrows move between its buttons. */
function MorePopover({ open, onToggle, onClose, children }: { open: boolean; onToggle: () => void; onClose: () => void; children: ReactNode }) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = usePopoverPlace(open)
  useEffect(() => {
    if (!open) return
    // On touch, focus in the angle field would raise the keyboard: start at the first button there.
    const touch = window.matchMedia('(pointer: coarse)').matches
    popoverRef.current?.querySelector<HTMLElement>(touch ? 'button:not(:disabled)' : FOCUSABLE)?.focus()
  }, [open, popoverRef])
  return (
    <div className="shape-picker shape-more">
      <button
        ref={triggerRef}
        type="button"
        className="shape-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={t.objects.shape.more}
        data-tip={t.objects.shape.moreTip}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            onToggle()
          }
        }}
      >
        <Icon name="more" size={18} />
      </button>
      {open && (
        <div
          ref={popoverRef}
          role="group"
          aria-label={t.objects.shape.more}
          className="shape-popover shape-more-popover"
          onBlur={(event) => {
            const next = event.relatedTarget
            if (next instanceof Node && !event.currentTarget.parentElement?.contains(next)) onClose()
          }}
          onKeyDown={(event) => {
            // Esc, or Enter after typing the angle, goes back to „Mehr“.
            if (event.key === 'Escape' || (event.key === 'Enter' && event.target instanceof HTMLInputElement)) {
              event.preventDefault()
              event.stopPropagation()
              onClose()
              triggerRef.current?.focus()
              return
            }
            if (!event.key.startsWith('Arrow') || event.target instanceof HTMLInputElement) return
            const items = Array.from(popoverRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
            const index = items.indexOf(document.activeElement as HTMLElement)
            const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1
            event.preventDefault()
            items[(index + step + items.length) % items.length]?.focus()
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

function AngleInput({ value, onCommit }: { value: number; onCommit: (value: number) => void }) {
  const cancelled = useRef(false)
  const [editing, setEditing] = useState(false),
    [text, setText] = useState('')
  const finish = () => {
    if (cancelled.current) {
      cancelled.current = false
      setEditing(false)
      return
    }
    const angle = Number(text.replace(',', '.'))
    setEditing(false)
    if (text.trim() && Number.isFinite(angle)) onCommit(angle)
  }
  return (
    <label className="shape-angle-input">
      <input
        aria-label={t.objects.shape.angleInput}
        type="text"
        inputMode="decimal"
        value={editing ? text : value.toFixed(1)}
        onFocus={() => {
          setText(value.toFixed(1))
          setEditing(true)
        }}
        onChange={(event) => setText(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
          // Esc drops the typed angle; the popover then closes and gives the focus back to „Mehr“.
          if (event.key === 'Escape') {
            cancelled.current = true
            setText(value.toFixed(1))
          }
        }}
      />
      <span>°</span>
    </label>
  )
}
