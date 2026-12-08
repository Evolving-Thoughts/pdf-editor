import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Icon } from './Icon'

const HINT_MS = 4000

type Place = { style: CSSProperties; side: 'left' | 'right'; above: boolean; arrow: number }

const HINT_ROOM = 96
const HINT_WIDTH = 300
const HINT_HEIGHT = 72

/** Controls that solve the lock (e.g. the redaction bar's buttons) carry this; the hint never covers them. */
export const KEEP_CLEAR = 'data-hint-keep-clear'

const overlaps = (a: DOMRect, b: { left: number; right: number; top: number; bottom: number }) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Where the hint sits: below the control, above it near the bottom edge (phone tab bar), kept inside the window.
 *  Over controls marked `KEEP_CLEAR` it moves past them, its arrow then pointing at them. */
function placeHint(target: HTMLElement): Place {
  const box = target.getBoundingClientRect()
  const arrow = Math.min(box.width / 2, 24)
  const fromRight = box.left + box.width / 2 > window.innerWidth / 2
  const above = box.bottom + HINT_ROOM > window.innerHeight
  const width = Math.min(HINT_WIDTH, window.innerWidth - 16)
  const horizontal = fromRight ? { left: box.right - width, right: box.right } : { left: box.left, right: box.left + width }
  const area = above ? { top: box.top - 8 - HINT_HEIGHT, bottom: box.top - 8 } : { top: box.bottom + 8, bottom: box.bottom + 8 + HINT_HEIGHT }
  const blocked = [...document.querySelectorAll<HTMLElement>(`[${KEEP_CLEAR}]`)]
    .map(element => element.getBoundingClientRect())
    .filter(rect => rect.width > 0 && rect.height > 0 && overlaps(rect, { ...horizontal, ...area }))
  const vertical = above
    ? { bottom: window.innerHeight - (blocked.length ? Math.min(...blocked.map(rect => rect.top)) : box.top) + 8 }
    : { top: (blocked.length ? Math.max(...blocked.map(rect => rect.bottom)) : box.bottom) + 8 }
  return {
    style: fromRight
      ? { ...vertical, right: Math.max(8, window.innerWidth - box.right) }
      : { ...vertical, left: Math.max(8, box.left) },
    side: fromRight ? 'right' : 'left',
    above,
    arrow,
  }
}

/** A tap with a finger or pen: there no tooltip shows on hover, so a control explains itself on the tap (T28.4). */
export const tapped = (event: { nativeEvent: Event }) => {
  const type = (event.nativeEvent as PointerEvent).pointerType
  return type === 'touch' || type === 'pen'
}

/** A hint stays while the pointer rests on its control or the control has keyboard focus;
 *  otherwise (a tap, a key for a tool elsewhere) for a few seconds. */
const holds = (target: HTMLElement) => target.matches(':hover') || target.matches(':focus-visible')

/** A short hint at a control, in a status region that exists before its text arrives, so it is announced.
 *  It stays while the pointer or keyboard focus is at the control and goes when both have left, on blur or Esc,
 *  and on any tap or click (also on touch, where buttons keep no focus). */
export function useLockHint() {
  const [hint, setHint] = useState<{ place: Place; text: string } | null>(null)
  const timer = useRef(0)
  const release = useRef(() => {})
  const end = useCallback(() => {
    window.clearTimeout(timer.current)
    release.current()
    release.current = () => {}
  }, [])
  useEffect(() => end, [end])
  const hide = useCallback(() => { end(); setHint(null) }, [end])
  const show = useCallback((target: HTMLElement, text: string) => {
    end()
    setHint({ place: placeHint(target), text })
    if (holds(target)) {
      const leave = () => { if (!target.matches(':focus-visible')) hide() }
      target.addEventListener('pointerleave', leave)
      release.current = () => target.removeEventListener('pointerleave', leave)
    } else {
      timer.current = window.setTimeout(hide, HINT_MS)
    }
  }, [end, hide])
  const visible = !!hint
  useEffect(() => {
    if (!visible) return
    document.addEventListener('pointerdown', hide, true)
    return () => document.removeEventListener('pointerdown', hide, true)
  }, [visible, hide])
  const region = (
    <span role="status" className="lock-hint" data-visible={hint ? true : undefined} data-side={hint?.place.side} data-above={hint?.place.above || undefined}
      style={{ ...hint?.place.style, '--hint-arrow': `${hint?.place.arrow ?? 0}px` } as CSSProperties}>
      {hint?.text ?? ''}
      {hint && <Icon name="close" size={14} className="lock-hint-close" />}
    </span>
  )
  return { visible, show, hide, region }
}
