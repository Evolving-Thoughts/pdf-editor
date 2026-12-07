import { useCallback, useRef, useState, type RefObject } from 'react'
import { BarGrip } from './BarGrip'
import { Icon } from './Icon'
import { FillSwatch, StylePicker, WidthSwatch } from './StylePicker'
import { useDismiss } from './useDismiss'
import { useMovableBar } from './useMovableBar'
import { SIGNATURE_INK, type Tool } from './tools'

interface DrawingToolbarProps {
  workspaceRef: RefObject<HTMLDivElement | null>
  tool: Tool
  color: string
  width: number
  eraserRadius: number
  onColor: (color: string) => void
  onWidth: (width: number) => void
  onEraserRadius: (radius: number) => void
  /** Strokes or markers exist; „Zeichnung löschen“ removes them all in one step. */
  canClear: boolean
  onClear: () => void
}

const COLORS = [
  { value: SIGNATURE_INK.color, label: 'Tinte' },
  { value: '#111111', label: 'Schwarz' },
  { value: '#2455c7', label: 'Blau' },
  { value: '#c72b32', label: 'Rot' },
]

const WIDTHS = [1, SIGNATURE_INK.width, 6].map((value, index) => ({ value, label: `${['Dünn', 'Mittel', 'Dick'][index]} · ${value} pt` }))

/** Widths of the two-row form and the column form beside a page with a narrow free strip (see app.css). */
const FORMS = { wide: 254, compact: 112, dockWhenCrowded: true }

/** Context options stay outside the scrolling PDF surface; only the grip moves them. */
export function DrawingToolbar({
  workspaceRef, tool, color, width, eraserRadius, onColor, onWidth, onEraserRadius, canClear, onClear,
}: DrawingToolbarProps) {
  // Without room beside the page the bar docks at the top, off the lower third of a page where one signs; the page start lies below it.
  const { barRef, position, docked, compact, grip, reset } = useMovableBar(workspaceRef, FORMS)
  const active = tool === 'pen' || tool === 'eraser'
  // A docked strip too narrow for every swatch (phones, 768 with the panel) shows colour and width as pickers, as the shape bar does (app.css).
  const [popover, setPopover] = useState<'color' | 'width' | null>(null)
  const pickersRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setPopover(null), [])
  useDismiss(popover !== null, pickersRef, close)
  const picker = (id: 'color' | 'width') => ({
    open: popover === id,
    onToggle: () => setPopover((current) => (current === id ? null : id)),
    onClose: close,
  })

  return (
    <div ref={barRef} className="drawing-toolbar" role="group" aria-label="Zeichenoptionen"
      hidden={!active} data-compact={compact || undefined} data-dock={docked ? 'top' : undefined} style={{ left: position.x, top: position.y }}>
      <BarGrip label="Kontextleiste verschieben" handlers={grip} />
      <div className="drawing-options">
        <span className="drawing-label">{tool === 'pen' ? 'Stift:' : 'Radierer'}</span>
        {tool === 'pen' && docked && (
          <div ref={pickersRef} className="drawing-pickers" onKeyDown={(event) => { if (event.key.startsWith('Arrow')) event.stopPropagation() }}>
            <StylePicker {...picker('color')} name="Stiftfarbe" options={COLORS} value={color}
              itemName={(option) => `Stiftfarbe: ${option.label}`} swatch={(value) => <FillSwatch value={value} round />} onPick={onColor} />
            <StylePicker {...picker('width')} name="Strichstärke" options={WIDTHS} value={width}
              itemName={(option) => `${option.value} pt Strichstärke`} swatch={(value) => <WidthSwatch width={value} />} onPick={onWidth} />
          </div>
        )}
        {tool === 'pen' && (
          <div className="drawing-colors" role="group" aria-label="Stiftfarbe">
            {COLORS.map((option) => (
              <button key={option.value} type="button" aria-label={option.label} data-tip={option.label}
                aria-pressed={color === option.value} onClick={() => onColor(option.value)}>
                <span className="color-dot" style={{ background: option.value }}>
                  {color === option.value && <Icon name="check" size={16} className="color-check" />}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="drawing-line-controls">
          {tool === 'pen' ? (
            <div className="drawing-widths" role="group" aria-label="Strichstärke">
              {[1, SIGNATURE_INK.width, 6].map((value, index) => (
                <button key={value} type="button" aria-label={`${value} pt Strichstärke`}
                  data-tip={`${['Dünn', 'Mittel', 'Dick'][index]} · ${value} pt`}
                  aria-pressed={width === value} onClick={() => onWidth(value)}>
                  <svg width="30" height="18" viewBox="0 0 30 18" fill="none" aria-hidden="true">
                    <path d={`M 4 ${value % 2 ? 9.5 : 9} H 26`}
                      stroke={width === value ? 'var(--accent)' : 'currentColor'}
                      strokeWidth={value} strokeLinecap="round" />
                  </svg>
                </button>
              ))}
            </div>
          ) : (
            <div className="drawing-eraser-sizes" role="group" aria-label="Radierergröße">
              {[8, 16, 24].map((radius, index) => (
                <button key={radius} type="button" aria-label={`${radius * 2} pt Radierergröße`}
                  data-tip={`${['Klein', 'Mittel', 'Groß'][index]} · ${radius * 2} pt Durchmesser`}
                  aria-pressed={eraserRadius === radius} onClick={() => onEraserRadius(radius)}>
                  <svg width="32" height="32" viewBox="0 0 54 54" fill="none" aria-hidden="true">
                    <circle cx="27" cy="27" r={radius} strokeWidth="2.4"
                      stroke={eraserRadius === radius ? 'var(--accent)' : 'currentColor'} />
                  </svg>
                </button>
              ))}
            </div>
          )}
          <button type="button" aria-label="Position zurücksetzen" data-tip="Position zurücksetzen"
            onClick={reset}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M 4 10 A 8 8 0 1 1 5 17 M 4 4 V 10 H 10" />
            </svg>
          </button>
        </div>
      </div>
      <button type="button" className="drawing-clear" disabled={!canClear}
        data-tip="Freihandstriche und Textmarker löschen · Formen, Texte, Bilder und PDF bleiben erhalten" onClick={onClear}>
        <Icon name="trash" size={16} /><span className="drawing-clear-label">Zeichnung löschen</span>
      </button>
    </div>
  )
}