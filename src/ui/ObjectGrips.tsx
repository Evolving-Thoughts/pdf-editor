import type { CSSProperties, PointerEvent } from 'react'
import type { Corner } from '../core/images/geometry'
import { arrowStep, arrowTurn } from '../core/overlayGesture'
import type { Step } from '../core/objectGeometry'
import { t } from '../i18n'

const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se']
type End = 'start' | 'end'

/**
 * The grips of a chosen picture or shape (T32.4): four corners or two ends, and the turning grip. A drag on one starts at
 * `onPointerDown` (the view's own gesture reads `data-corner`, `data-endpoint`, `data-rotate`); arrow keys on one come back as
 * steps. The turning grip keeps the floating bar clear of it (`data-bar-clear`).
 */
export function ObjectGrips({ corners, ends, rotate, onPointerDown, onCorner, onEnd, onTurn }: {
  /** The name of each corner grip; absent for a line, which has ends instead. */
  corners?: (corner: Corner) => string
  ends?: { label: (first: boolean) => string; place: (end: End) => CSSProperties }
  /** The turning grip's name; absent for what does not turn (a form field). */
  rotate?: string
  onPointerDown: (event: PointerEvent<HTMLElement>) => void
  onCorner?: (corner: Corner, step: Step) => void
  onEnd?: (end: End, step: Step) => void
  onTurn?: (degrees: number) => void
}) {
  const keyed = <T,>(apply: ((which: T, step: Step) => void) | undefined, which: T) => (event: React.KeyboardEvent) => {
    const step = arrowStep(event)
    if (!step || !apply) return
    event.preventDefault(); event.stopPropagation()
    apply(which, step)
  }
  return <>
    {corners && CORNERS.map(corner => (
      <button key={corner} className={`image-handle ${corner}`} type="button" aria-label={corners(corner)} data-tip={t.objects.dragScale}
        data-corner={corner} onPointerDown={onPointerDown} onKeyDown={keyed(onCorner, corner)}><span /></button>
    ))}
    {ends && (['start', 'end'] as const).map(end => (
      <button key={end} type="button" className="image-handle shape-endpoint" data-endpoint={end} style={ends.place(end)}
        aria-label={ends.label(end === 'start')} onPointerDown={onPointerDown} onKeyDown={keyed(onEnd, end)}><span /></button>
    ))}
    {rotate && onTurn && <button type="button" className="image-rotate-handle" data-rotate="true" data-bar-clear aria-label={rotate} data-tip={t.objects.dragRotate}
      onPointerDown={onPointerDown} onKeyDown={event => {
        const turn = arrowTurn(event)
        if (turn === null) return
        event.preventDefault(); event.stopPropagation()
        onTurn(turn)
      }}><span><RotationIcon clockwise /></span></button>}
  </>
}

export function RotationIcon({ clockwise = false }: { clockwise?: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={clockwise ? 'M 21 10 a 9 9 0 1 0 -1.5 7 M 21 4 v 6 h -6' : 'M 3 10 a 9 9 0 1 1 1.5 7 M 3 4 v 6 h 6'} />
  </svg>
}
