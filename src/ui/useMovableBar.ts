import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { BAR_HOME, barKeyTarget, boundBar, homeBar, type BarPosition } from '../core/barPosition'

const fit = (next: BarPosition, workspace: HTMLElement, bar: HTMLElement) => boundBar(next,
  { width: workspace.clientWidth, height: workspace.clientHeight }, { width: bar.offsetWidth, height: bar.offsetHeight })

function measureHome(workspace: HTMLElement, bar: HTMLElement): BarPosition {
  const sheet = workspace.querySelector<HTMLElement>('.pages .page, .pages .page-slot')
  const origin = workspace.getBoundingClientRect()
  const box = sheet?.getBoundingClientRect()
  return homeBar({ width: workspace.clientWidth, height: workspace.clientHeight }, { width: bar.offsetWidth, height: bar.offsetHeight },
    box ? { left: box.left - origin.left, right: box.right - origin.left } : null)
}

const same = (a: BarPosition, b: BarPosition) => a.x === b.x && a.y === b.y

/** A toolbar that stays outside the scrolling PDF surface; only its grip moves it. Until moved it keeps off the page where it can. */
export function useMovableBar(workspaceRef: RefObject<HTMLDivElement | null>) {
  const barRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; x: number; y: number; from: BarPosition; moved: BarPosition | null } | null>(null)
  const [home, setHome] = useState(BAR_HOME)
  const [moved, setMoved] = useState<BarPosition | null>(null)
  const position = moved ?? home

  const bounded = (next: BarPosition) => {
    const workspace = workspaceRef.current, bar = barRef.current
    return workspace && bar ? fit(next, workspace, bar) : next
  }

  // Page size and place change with zoom and layout: follow them while the bar sits at home.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every render on purpose; only a changed home is set
  useLayoutEffect(() => {
    const workspace = workspaceRef.current, bar = barRef.current
    if (moved || !workspace || !bar || bar.hidden) return
    const next = measureHome(workspace, bar)
    setHome(current => same(current, next) ? current : next)
  })

  // A smaller viewport or differently sized options must not strand the grip.
  useEffect(() => {
    const workspace = workspaceRef.current
    const bar = barRef.current
    if (!workspace || !bar) return
    const observer = new ResizeObserver(() => {
      if (bar.hidden) return
      const next = measureHome(workspace, bar)
      setHome(current => same(current, next) ? current : next)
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
  return { barRef, position, grip, reset: () => setMoved(null) }
}
