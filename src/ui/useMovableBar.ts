import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { BAR_HOME, barKeyTarget, boundBar, homeLayout, homePosition, type BarForms, type BarHome, type BarPosition } from '../core/barPosition'

const fit = (next: BarPosition, workspace: HTMLElement, bar: HTMLElement) => boundBar(next,
  { width: workspace.clientWidth, height: workspace.clientHeight }, { width: bar.offsetWidth, height: bar.offsetHeight })

function measureHome(workspace: HTMLElement, forms: BarForms): BarHome {
  const sheet = workspace.querySelector<HTMLElement>('.pages .page, .pages .page-slot')
  const origin = workspace.getBoundingClientRect()
  const box = sheet?.getBoundingClientRect()
  return homeLayout({ width: workspace.clientWidth, height: workspace.clientHeight }, forms,
    box ? { left: box.left - origin.left, right: box.right - origin.left } : null)
}

const same = (a: BarPosition, b: BarPosition) => a.x === b.x && a.y === b.y
const sameHome = (a: BarHome, b: BarHome) => a.kind === b.kind && same(homePosition(a), homePosition(b)) && (a.kind !== 'beside' || b.kind !== 'beside' || a.compact === b.compact)
/** Room the page leaves for a bar docked at the top (see app.css). */
const DOCK_HEIGHT = '--bar-dock-h'

/**
 * A toolbar that stays outside the scrolling PDF surface; only its grip moves it. Until moved it keeps off the page where it can:
 * beside it, as a narrow column when only that fits, docked at the top of a narrow (or, with `dockWhenCrowded`, crowded) workspace.
 */
export function useMovableBar(workspaceRef: RefObject<HTMLDivElement | null>, forms: BarForms) {
  const barRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; x: number; y: number; from: BarPosition; moved: BarPosition | null } | null>(null)
  const [home, setHomeState] = useState<BarHome>({ kind: 'corner', position: BAR_HOME })
  const [moved, setMoved] = useState<BarPosition | null>(null)
  const position = moved ?? homePosition(home)
  const { wide, compact: compactWidth, dockWhenCrowded } = forms
  /** The tallest the docked strip has been since it docked: switching pen and eraser must not move the page. */
  const dockedHeight = useRef(0)
  const reserve = (workspace: HTMLElement, bar: HTMLElement) => {
    dockedHeight.current = Math.max(dockedHeight.current, bar.offsetHeight)
    workspace.style.setProperty(DOCK_HEIGHT, `${dockedHeight.current}px`)
  }
  const measure = (workspace: HTMLElement, bar: HTMLElement) => {
    const next = measureHome(workspace, { wide, compact: compactWidth, dockWhenCrowded })
    setHomeState(current => sameHome(current, next) ? current : next)
    // Only the strip's own height counts, not the bar's height from before it took the docked layout.
    if (next.kind === 'docked') { if (bar.dataset.dock) reserve(workspace, bar) }
    else dockedHeight.current = 0
  }

  const measureRef = useRef(measure), movedRef = useRef(moved)
  useLayoutEffect(() => { measureRef.current = measure; movedRef.current = moved })

  const bounded = (next: BarPosition) => {
    const workspace = workspaceRef.current, bar = barRef.current
    return workspace && bar ? fit(next, workspace, bar) : next
  }

  // Page size and place change with zoom and layout: follow them while the bar sits at home.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every render on purpose; only a changed home is set
  useLayoutEffect(() => {
    const workspace = workspaceRef.current, bar = barRef.current
    if (!workspace || !bar) return
    if (bar.hidden) { dockedHeight.current = 0; return }
    if (!moved) measure(workspace, bar)
    else if (home.kind === 'docked') reserve(workspace, bar)
  })

  // A smaller viewport or differently sized options must not strand the grip.
  useEffect(() => {
    const workspace = workspaceRef.current
    const bar = barRef.current
    if (!workspace || !bar) return
    const observer = new ResizeObserver(() => {
      if (bar.hidden) return
      if (!movedRef.current) measureRef.current(workspace, bar)
      setMoved((current) => {
        if (!current) return current
        const bound = fit(current, workspace, bar)
        return same(bound, current) ? current : bound
      })
    })
    observer.observe(workspace)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [workspaceRef])

  const stopDrag = (event: React.PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (cancelled) setMoved(drag.moved && bounded(drag.moved))
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const grip = {
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!event.isPrimary || event.button !== 0) return
      event.currentTarget.focus()
      dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, from: position, moved }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      setMoved(bounded({ x: drag.from.x + event.clientX - drag.x, y: drag.from.y + event.clientY - drag.y }))
    },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => stopDrag(event),
    onPointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => stopDrag(event, true),
    onLostPointerCapture: (event: React.PointerEvent<HTMLButtonElement>) => stopDrag(event, true),
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      const target = barKeyTarget(event, position)
      if (!target) return
      event.preventDefault()
      event.stopPropagation()
      setMoved(event.key === 'Home' ? null : bounded(target))
    },
  }
  return { barRef, position, docked: home.kind === 'docked', compact: home.kind === 'beside' && home.compact, grip, reset: () => setMoved(null) }
}
