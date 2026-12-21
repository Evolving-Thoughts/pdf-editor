import { useCallback, useEffect, useRef } from 'react'
import { Icon } from './Icon'
import { barItem, placeHint } from './tools'
import { useHelpWording } from './device'
import { wordHelp } from '../core/help'
import { useDismiss, useFocusBack } from './useDismiss'
import { t } from '../i18n'

// Verified against pdf-lib's ZapfDingbats encoding (scripts: dingbats check).
const SYMBOLS = [
  '✓',
  '✔',
  '✕',
  '✖',
  '✗',
  '✘',
  '■',
  '❑',
  '●',
  '◆',
  '★',
  '✦',
  '➔',
  '✎',
  '✉',
  '☎',
]

interface SymbolPickerProps {
  value: string
  active: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (symbol: string) => void
  singleKeys?: boolean
}

/** Bar picker: choosing a symbol arms the symbol placement tool. */
export function SymbolPicker({ value, active, open, onOpenChange, onPick, singleKeys = false }: SymbolPickerProps) {
  const wording = useHelpWording()
  const wrapRef = useRef<HTMLSpanElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLSpanElement>(null)
  const close = useCallback(() => onOpenChange(false), [onOpenChange])
  useDismiss(open, wrapRef, close)
  const focusBack = useFocusBack(open, buttonRef)
  useEffect(() => { if (open) popoverRef.current?.querySelector<HTMLElement>('button')?.focus() }, [open])
  const pick = (symbol: string) => {
    onOpenChange(false)
    onPick(symbol)
    focusBack()
  }

  return (
    <span className="symbol-picker" ref={wrapRef}
      onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); close(); focusBack() } }}>
      <button
        ref={buttonRef}
        type="button"
        className="bar-task"
        aria-label={t.bar.recentNamed(t.objects.symbol.choose)}
        aria-expanded={open}
        aria-pressed={active}
        aria-keyshortcuts={singleKeys ? barItem('symbol').key : undefined}
        aria-description={placeHint(barItem('symbol'), wording)}
        data-tip={wordHelp(t.objects.symbol.chooseTip, wording)} data-tip-key={singleKeys ? barItem('symbol').key : undefined}
        onClick={() => onOpenChange(!open)}
      >
        <Icon name="symbol" /><span className="bar-label"><span aria-hidden="true">{value}</span> {t.objects.symbol.label}</span>
        <Icon name="chevron-down" size={16} className="bar-chevron" />
      </button>
      {open && (
        <span className="symbol-popover" ref={popoverRef}>
          {SYMBOLS.map((symbol) => (
            <button
              key={symbol}
              type="button"
              aria-label={t.objects.symbol.named(symbol)}
              onPointerDown={(event) => {
                event.preventDefault()
                pick(symbol)
              }}
              onClick={() => pick(symbol)}
            >
              {symbol}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}
