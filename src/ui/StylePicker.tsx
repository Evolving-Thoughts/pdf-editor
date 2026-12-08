import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'
import { menuKeys } from './menuKeys'
import { usePopoverPlace } from './usePopoverPlace'
import { t } from '../i18n'

/** One choice of a swatch picker. */
export interface Choice<T> { value: T; label: string }

export function StylePicker<T extends string | number | null>({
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
        aria-label={`${name} (${current?.label ?? t.objects.custom})`}
        data-tip={`${name}: ${current?.label ?? t.objects.custom}`}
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


export function FillSwatch({ value, round = false }: { value: string | null; round?: boolean }) {
  return (
    <span
      className={`shape-swatch${round ? ' round' : ''}${value === null ? ' no-color' : value === '#ffffff' ? ' light-color' : ''}`}
      style={value ? { background: value } : undefined}
      aria-hidden="true"
    />
  )
}
export function StrokeSwatch({ value }: { value: string | null }) {
  return (
    <span
      className={`shape-swatch ring${value === null ? ' no-color' : ''}`}
      style={value ? { borderColor: value } : undefined}
      aria-hidden="true"
    />
  )
}
export function WidthSwatch({ width }: { width: number }) {
  return (
    <svg className="shape-width-swatch" width="28" height="20" viewBox="0 0 28 20" aria-hidden="true">
      <path d="M 4 10 H 24" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
    </svg>
  )
}

