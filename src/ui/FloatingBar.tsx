import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEventHandler, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { floatingBarPosition } from '../core/barPosition'
import type { ScreenRect } from '../core/rects'
import { PHONE_WIDTH } from './foilPanelPreference'

interface Props {
  /** The element the bar belongs to; the bar sits above it, or below when there is no room. */
  anchor: RefObject<HTMLElement | null>
  barRef?: RefObject<HTMLDivElement | null>
  className: string
  label: string
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  /** On phones the bar is a one-row sheet over the tab bar (on the keyboard while it is open) instead of floating at the element (T26.10). */
  dock?: boolean
  /** A tap on one of its buttons leaves the focus where it is (the caret in a text field, the keyboard open). */
  keepsFocus?: boolean
  children: ReactNode
}

const phoneQuery = () => window.matchMedia(`(max-width: ${PHONE_WIDTH}px)`)
const subscribePhone = (change: () => void) => {
  const query = phoneQuery()
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}
const isPhone = () => phoneQuery().matches

/** How far the on-screen keyboard reaches up from the bottom of the layout viewport (0 without one). */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const view = window.visualViewport
    if (!active || !view) return
    const measure = () => setInset(Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)))
    measure()
    view.addEventListener('resize', measure)
    view.addEventListener('scroll', measure)
    return () => {
      view.removeEventListener('resize', measure)
      view.removeEventListener('scroll', measure)
    }
  }, [active])
  return active ? inset : 0
}

/** Buttons act on click; without the pointerdown's default the focus (and an open keyboard) stays in the field. */
function keepFocus(event: PointerEvent<HTMLDivElement>) {
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('button') && !target.closest('input, select, textarea')) event.preventDefault()
}

type Placement = { left: number; top: number; hidden: boolean }

function place(target: HTMLElement | null, bar: HTMLElement | null, set: (update: (previous: Placement | null) => Placement | null) => void) {
  if (!target || !bar) return
  // Handles that stick out of the element (a turned textbox's grip) belong to it: the bar keeps clear of them too.
  const box = [...target.querySelectorAll('[data-bar-clear]')].map(el => el.getBoundingClientRect()).reduce<ScreenRect>((all, r) =>
    ({ left: Math.min(all.left, r.left), top: Math.min(all.top, r.top), right: Math.max(all.right, r.right), bottom: Math.max(all.bottom, r.bottom) }), target.getBoundingClientRect())
  const next = floatingBarPosition(
      { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
      { width: bar.offsetWidth, height: bar.offsetHeight },
      visibleArea(target),
    )
  set(previous => previous && previous.left === next.left && previous.top === next.top && previous.hidden === next.hidden ? previous : next)
}

const viewport = (): ScreenRect => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })

/** The visible part of the page scroller: bars stay inside it, never under app chrome such as the save notice. */
function visibleArea(anchor: HTMLElement): ScreenRect {
  const screen = viewport()
  const scroller = anchor.closest('.pages')?.getBoundingClientRect()
  if (!scroller) return screen
  return {
    left: Math.max(screen.left, scroller.left), top: Math.max(screen.top, scroller.top),
    right: Math.min(screen.right, scroller.right), bottom: Math.min(screen.bottom, scroller.bottom),
  }
}

/**
 * A toolbar for one element, rendered on top of everything (portal, fixed
 * position). It follows the element while scrolling and zooming and is not
 * rotated or clipped with the page.
 */
export function FloatingBar({ anchor, barRef, className, label, onKeyDown, dock = false, keepsFocus = false, children }: Props) {
  const ownRef = useRef<HTMLDivElement>(null)
  const ref = barRef ?? ownRef
  const [position, setPosition] = useState<Placement | null>(null)
  const docked = useSyncExternalStore(subscribePhone, isPhone) && dock
  const keyboard = useKeyboardInset(docked)

  // Layout can change with every render of the owner (text, zoom, rotation).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every render on purpose; place() only sets a changed position
  useLayoutEffect(() => place(anchor.current, ref.current, setPosition))
  useEffect(() => {
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => place(anchor.current, ref.current, setPosition))
    }
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    const observer = new ResizeObserver(schedule)
    if (anchor.current) observer.observe(anchor.current)
    if (ref.current) observer.observe(ref.current)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      observer.disconnect()
    }
  }, [anchor, ref])
  return createPortal(
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      className={`floating-bar ${className}`}
      data-docked={docked || undefined}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        // The bar lives in a portal, but React still bubbles its presses to the object it belongs to, which would start a drag.
        event.stopPropagation()
        if (keepsFocus) keepFocus(event)
      }}
      style={docked ? { '--keyboard-inset': `${keyboard}px` } as CSSProperties : {
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        // Before the first measurement the bar is only transparent: its fields must already take focus.
        opacity: position ? undefined : 0,
        visibility: position?.hidden ? 'hidden' : undefined,
      }}
    >
      {children}
    </div>,
    document.body,
  )
}
