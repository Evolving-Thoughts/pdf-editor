import { useEffect, useId, type ButtonHTMLAttributes, type MouseEvent, type Ref } from 'react'
import type { LockReason } from '../core/locks'
import { tapped, useLockHint } from './useLockHint'

/**
 * A control that stays focusable while it cannot act: `aria-disabled` instead of `disabled`,
 * the reason as its description, and a short hint at the control when it is pressed anyway.
 * `explain`: a limit it acts despite (the lock at „Text ändern“), said in the same hint when it is tapped (T28.4).
 */
export function LockableButton({ reason, explain, onClick, onBlur, onKeyDown, ref, children, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { reason: LockReason; explain?: string; ref?: Ref<HTMLButtonElement> }) {
  const id = useId()
  const hint = useLockHint()
  const { hide } = hint
  useEffect(() => { if (!reason) hide() }, [reason, hide])
  return (
    <>
      <button ref={ref} type="button" {...props} aria-disabled={reason ? 'true' : undefined}
        aria-describedby={reason ? `${id}-reason` : props['aria-describedby']}
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          if (!reason) {
            onClick?.(event)
            if (explain && tapped(event)) hint.show(event.currentTarget, explain)
            return
          }
          event.preventDefault()
          hint.show(event.currentTarget, reason)
        }}
        onBlur={event => { hint.hide(); onBlur?.(event) }}
        onKeyDown={event => {
          // Esc first closes only the hint, not the dialog or tool around the button.
          if (event.key === 'Escape' && hint.visible) { event.preventDefault(); event.stopPropagation(); hint.hide(); return }
          onKeyDown?.(event)
        }}>
        {children}
      </button>
      {reason && <span id={`${id}-reason`} className="visually-hidden">{reason}</span>}
      {hint.region}
    </>
  )
}
