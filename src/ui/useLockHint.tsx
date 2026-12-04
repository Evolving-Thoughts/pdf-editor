import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'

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

/** A short hint at a control, in a status region that exists before its text arrives, so it is announced. */
export function useLockHint() {
  const [hint, setHint] = useState<{ place: Place; text: string } | null>(null)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const hide = useCallback(() => { window.clearTimeout(timer.current); setHint(null) }, [])
  const show = useCallback((target: HTMLElement, text: string) => {
    window.clearTimeout(timer.current)
    setHint({ place: placeHint(target), text })
    timer.current = window.setTimeout(() => setHint(null), HINT_MS)
  }, [])
  const region = (
    <span role="status" className="lock-hint" data-visible={hint ? true : undefined} data-side={hint?.place.side} data-above={hint?.place.above || undefined}
      style={{ ...hint?.place.style, '--hint-arrow': `${hint?.place.arrow ?? 0}px` } as CSSProperties}>
      {hint?.text ?? ''}
    </span>
  )
  return { visible: !!hint, show, hide, region }
}
