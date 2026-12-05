import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { removeOverlay, updateOverlay } from '../core/commands'
import type { EditorStore } from '../core/editorStore'
import type { ShapeKind, ShapeOverlay } from '../core/model'
import { shapeGeometry, rotateShape, type ShapeChanges, type ShapeStyle } from '../core/shapes'
import type { Bounds } from '../core/images/geometry'
import { RotationIcon } from './ImageView'
import { BarGrip } from './BarGrip'
import { Icon } from './Icon'
import { menuKeys } from './menuKeys'
import { useDismiss } from './useDismiss'
import { useMovableBar } from './useMovableBar'
import { SHAPE_TOOLS } from './tools'

export type DrawnShapeKind = Exclude<ShapeKind, 'signature'>

/**
 * What the shape bar edits. With a shape tool chosen it is there before the first shape (T24.3): it docks right away,
 * so the page does not move under the shape being drawn, and its choices are the style of the next shape.
 */
export type ShapeBarSubject =
  /** A selected shape; every change is one command on the stack. */
  | { kind: 'shape'; shape: ShapeOverlay; pageSize: Bounds }
  /** No shape selected: the style the next shape of this tool gets (a setting, not a document change). */
  | { kind: 'next'; tool: DrawnShapeKind; style: ShapeStyle }

/** At most one popover of the bar is open. */
type ShapePopover = 'fill' | 'stroke' | 'width' | 'more'

/** Width of the form beside the page, as the drawing bar's (see app.css); without room it docks at the top. */
const SHAPE_FORMS = { wide: 254, compact: null, dockWhenCrowded: true }
interface Choice<T> { value: T; label: string }
const FILL: Choice<string | null>[] = [
  { value: null, label: 'Keine Füllung' },
  { value: '#ffffff', label: 'Weiß' },
  { value: '#ffe34d', label: 'Gelb' },
  { value: '#2455c7', label: 'Blau' },
]
const STROKE: Choice<string | null>[] = [
  { value: null, label: 'Keine Kontur' },
  { value: '#111111', label: 'Schwarz' },
  { value: '#2455c7', label: 'Blau' },
  { value: '#c72b32', label: 'Rot' },
]
const MARKER: Choice<string | null>[] = [
  { value: '#ffe34d', label: 'Gelb' },
  { value: '#70d99a', label: 'Grün' },
  { value: '#ff88bd', label: 'Rosa' },
]
const WEIGHTS = ['Dünn', 'Mittel', 'Dick']
const widths = (marker: boolean): Choice<number>[] =>
  (marker ? [12, 24, 36] : [1, 3, 6]).map((value, index) => ({ value, label: `${WEIGHTS[index]} · ${value} pt` }))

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
    if (shape) commit({ ...shapeGeometry(shape), ...change })
    onStyle(kind, next)
  }
  const { barRef, position, docked, grip, reset } = useMovableBar(workspaceRef, SHAPE_FORMS)
  const [popover, setPopover] = useState<ShapePopover | null>(null)
  const optionsRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setPopover(null), [])
  useDismiss(popover !== null, optionsRef, close)
  // Docked over a selected shape (select tool, crowded desktop) the bar pushes the page down: keep the shape in view.
  const shapeId = shape?.id
  useEffect(() => {
    if (!docked || !shapeId) return
    const frame = requestAnimationFrame(() => document.querySelector(`[data-shape-id="${shapeId}"]`)?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [docked, shapeId])
  const widthName = marker ? 'Textmarkerbreite' : 'Konturstärke'
  const picker = (id: ShapePopover) => ({
    open: popover === id,
    onToggle: () => setPopover((current) => (current === id ? null : id)),
    onClose: close,
  })
  const toolLabel = SHAPE_TOOLS.find((option) => option.tool === kind)?.label ?? 'Form'

  return (
    <div
      ref={barRef}
      className="drawing-toolbar shape-toolbar"
      role="group"
      aria-label="Formoptionen"
      aria-description={shape ? undefined : `Gilt für die nächste Form: ${toolLabel}`}
      data-dock={docked ? 'top' : undefined}
      data-subject={subject.kind}
      style={{ left: position.x, top: position.y }}
    >
      <BarGrip label="Formleiste verschieben" handlers={grip} />
      <div
        ref={optionsRef}
        className="drawing-options shape-options"
        onKeyDown={(event) => {
          if (event.key.startsWith('Arrow')) event.stopPropagation()
        }}
      >
        <span className="drawing-label" title={shape ? undefined : 'Gilt für die nächste Form'}>
          {toolLabel}:
        </span>
        {closed && (
          <StylePicker
            {...picker('fill')}
            name="Füllung"
            options={FILL}
            value={style.fill}
            itemName={(option) => `Füllung: ${option.label}`}
            swatch={(value) => <FillSwatch value={value} />}
            onPick={(fill) => restyle({ fill })}
          />
        )}
        <StylePicker
          {...picker('stroke')}
          name={marker ? 'Farbe' : 'Kontur'}
          options={marker ? MARKER : STROKE}
          value={style.strokeColor}
          itemName={(option) => `${marker ? 'Farbe' : 'Kontur'}: ${option.label}`}
          swatch={(value) => (marker ? <FillSwatch value={value} round /> : <StrokeSwatch value={value} />)}
          onPick={(strokeColor) => restyle({ strokeColor })}
        />
        <StylePicker
          {...picker('width')}
          name={widthName}
          caption={marker ? 'Breite' : 'Stärke'}
          options={widths(marker)}
          value={style.strokeWidth}
          itemName={(option) => `${option.value} pt ${widthName}`}
          swatch={(value) => <WidthSwatch width={marker ? value / 3 : value} />}
          onPick={(strokeWidth) => restyle({ strokeWidth })}
        />
        <MorePopover {...picker('more')}>
          {shape && subject.kind === 'shape' && (
            <div className="shape-row shape-angle">
              <span>Winkel</span>
              <AngleInput
                value={shape.rotation}
                onCommit={(angle) => commit(rotateShape(shapeGeometry(shape), angle, subject.pageSize))}
              />
              <button
                type="button"
                aria-label="Form 90° gegen den Uhrzeigersinn drehen"
                title="90° gegen den Uhrzeigersinn drehen"
                onClick={() => commit(rotateShape(shapeGeometry(shape), shape.rotation - 90, subject.pageSize))}
              >
                <RotationIcon />
              </button>
              <button
                type="button"
                aria-label="Form 90° im Uhrzeigersinn drehen"
                title="90° im Uhrzeigersinn drehen"
                onClick={() => commit(rotateShape(shapeGeometry(shape), shape.rotation + 90, subject.pageSize))}
              >
                <RotationIcon clockwise />
              </button>
            </div>
          )}
          <button type="button" className="shape-reset" aria-label="Formleiste zurücksetzen" onClick={() => { reset(); close() }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M 4 10 A 8 8 0 1 1 5 17 M 4 4 V 10 H 10" />
            </svg>
            Leiste an ihren Platz
          </button>
        </MorePopover>
      </div>
      {shape && (
        <button
          type="button"
          className="drawing-clear shape-delete"
          onClick={() => {
            store.dispatch(removeOverlay(shape))
            onSelect(null)
          }}
        >
          <Icon name="trash" size={16} />
          <span>Element löschen</span>
        </button>
      )}
    </div>
  )
}

/** Keeps a popover inside the workspace: shifted left at the right edge, above the trigger when there is no room below. */
function usePopoverPlace(open: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const popover = ref.current
    if (!open || !popover) return
    const area = popover.closest('.workspace')?.getBoundingClientRect() ?? document.documentElement.getBoundingClientRect()
    const box = popover.getBoundingClientRect()
    const overflow = box.right - (Math.min(area.right, window.innerWidth) - 8)
    if (overflow > 0) popover.style.left = `${Math.min(0, -overflow)}px`
    if (box.bottom > Math.min(area.bottom, window.innerHeight) - 8) popover.dataset.side = 'top'
  }, [open])
  return ref
}

function StylePicker<T extends string | number | null>({
  name,
  caption = name,
  options,
  value,
  itemName,
  swatch,
  open,
  onToggle,
  onClose,
  onPick,
}: {
  name: string
  caption?: string
  options: Choice<T>[]
  value: T
  itemName: (option: Choice<T>) => string
  swatch: (value: T) => ReactNode
  open: boolean
  onToggle: () => void
  onClose: () => void
  onPick: (value: T) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = usePopoverPlace(open)
  const current = options.find((option) => option.value === value)
  useEffect(() => {
    if (!open) return
    const items = popoverRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]')
    const checked = popoverRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')
    ;(checked ?? items?.[0])?.focus()
  }, [open, popoverRef])
  const closeTo = (restore: boolean) => {
    onClose()
    if (restore) triggerRef.current?.focus()
  }
  return (
    <div className="shape-picker">
      <button
        ref={triggerRef}
        type="button"
        className="shape-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name} (${current?.label ?? 'eigene'})`}
        title={`${name}: ${current?.label ?? 'eigene'}`}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            onToggle()
          }
        }}
      >
        {swatch(value)}
        <span className="shape-trigger-caption" aria-hidden="true">{caption}</span>
        <svg className="shape-trigger-chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M 2 3.5 L 5 6.5 L 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div
          ref={popoverRef}
          role="menu"
          aria-label={name}
          className="shape-popover"
          onKeyDown={(event) => menuKeys(popoverRef.current, closeTo)(event)}
        >
          {options.map((option) => (
            <button
              key={String(option.value)}
              type="button"
              role="menuitemradio"
              aria-checked={option.value === value}
              aria-label={itemName(option)}
              onClick={() => {
                onPick(option.value)
                closeTo(true)
              }}
            >
              {swatch(option.value)}
              <span className="shape-popover-label">{option.label}</span>
              {option.value === value && <Icon name="check" size={16} className="shape-popover-check" />}
            </button>
          ))}
        </div>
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
        aria-label="Mehr Formoptionen"
        title="Winkel und mehr"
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
          aria-label="Mehr Formoptionen"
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

function FillSwatch({ value, round = false }: { value: string | null; round?: boolean }) {
  return (
    <span
      className={`shape-swatch${round ? ' round' : ''}${value === null ? ' no-color' : value === '#ffffff' ? ' light-color' : ''}`}
      style={value ? { background: value } : undefined}
      aria-hidden="true"
    />
  )
}
function StrokeSwatch({ value }: { value: string | null }) {
  return (
    <span
      className={`shape-swatch ring${value === null ? ' no-color' : ''}`}
      style={value ? { borderColor: value } : undefined}
      aria-hidden="true"
    />
  )
}
function WidthSwatch({ width }: { width: number }) {
  return (
    <svg className="shape-width-swatch" width="28" height="20" viewBox="0 0 28 20" aria-hidden="true">
      <path d="M 4 10 H 24" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
    </svg>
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
        aria-label="Formwinkel in Grad"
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
