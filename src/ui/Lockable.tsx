import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type MouseEvent, type Ref } from 'react'
import type { LockReason } from './locks'

const HINT_MS = 4000

type Place = { style: CSSProperties; side: 'left' | 'right'; above: boolean; arrow: number }

const HINT_ROOM = 96

/** Where the hint sits: below the control, above it near the bottom edge (phone tab bar), kept inside the window. */
function placeHint(target: HTMLElement): Place {
  const box = target.getBoundingClientRect()
  const arrow = Math.min(box.width / 2, 24)
  const fromRight = box.left + box.width / 2 > window.innerWidth / 2
  const above = box.bottom + HINT_ROOM > window.innerHeight
  const vertical = above ? { bottom: window.innerHeight - box.top + 8 } : { top: box.bottom + 8 }
  return {
    style: fromRight
      ? { ...vertical, right: Math.max(8, window.innerWidth - box.right) }
      : { ...vertical, left: Math.max(8, box.left) },
    side: fromRight ? 'right' : 'left',
    above,
    arrow,
  }
}

/**
 * A control that stays focusable while it cannot act: `aria-disabled` instead of `disabled`,
 * the reason as its description, and a short hint at the control when it is pressed anyway.
 * The hint lives in a status region that exists before its text arrives, so it is announced.
 */
export function LockableButton({ reason, onClick, onBlur, onKeyDown, ref, children, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { reason: LockReason; ref?: Ref<HTMLButtonElement> }) {
  const id = useId()
  const [place, setPlace] = useState<Place | null>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const hide = () => { window.clearTimeout(timer.current); setPlace(null) }
  const show = (target: HTMLElement) => {
    window.clearTimeout(timer.current)
    setPlace(placeHint(target))
    timer.current = window.setTimeout(() => setPlace(null), HINT_MS)
  }
  const visible = !!reason && !!place
  return (
    <>
      <button ref={ref} type="button" {...props} aria-disabled={reason ? 'true' : undefined}
        aria-describedby={reason ? `${id}-reason` : props['aria-describedby']}
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          if (!reason) { onClick?.(event); return }
          event.preventDefault()
          show(event.currentTarget)
        }}
        onBlur={event => { hide(); onBlur?.(event) }}
        onKeyDown={event => {
          if (event.key === 'Escape' && visible) hide()
          onKeyDown?.(event)
        }}>
        {children}
      </button>
      {reason && <span id={`${id}-reason`} className="visually-hidden">{reason}</span>}
      <span role="status" className="lock-hint" data-visible={visible || undefined} data-side={place?.side} data-above={place?.above || undefined}
        style={{ ...place?.style, '--hint-arrow': `${place?.arrow ?? 0}px` } as CSSProperties}>
        {visible ? reason : ''}
      </span>
    </>
  )
}
