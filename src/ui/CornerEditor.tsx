import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Point, Quad } from '../core/scan/geometry'
import { t } from '../i18n'

/**
 * The picture with the four corners of the page on it (T39.10). Each corner is a button: drag it with mouse, pen or finger, or
 * move it with the arrow keys (Shift: larger steps). What lies outside the corners is dimmed.
 */
export function CornerEditor({ bitmap, width, height, quad, onMove, maxHeight }: {
  bitmap: ImageBitmap
  width: number
  height: number
  quad: Quad
  onMove: (index: number, point: Point) => void
  /** CSS pixels the picture may take up at most. */
  maxHeight: number
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [room, setRoom] = useState(0)
  const [said, setSaid] = useState('')
  const grab = useRef<{ index: number; dx: number; dy: number } | null>(null)

  useLayoutEffect(() => {
    const element = wrap.current
    if (!element) return
    const observer = new ResizeObserver(() => setRoom(element.clientWidth))
    observer.observe(element)
    setRoom(element.clientWidth)
    return () => observer.disconnect()
  }, [])
  const scale = room ? Math.min(room / width, maxHeight / height) : 0
  const shownWidth = Math.round(width * scale), shownHeight = Math.round(height * scale)

  useEffect(() => {
    const element = canvas.current
    if (!element || !scale) return
    const ratio = window.devicePixelRatio || 1
    element.width = Math.round(shownWidth * ratio)
    element.height = Math.round(shownHeight * ratio)
    element.getContext('2d')?.drawImage(bitmap, 0, 0, element.width, element.height)
  }, [bitmap, scale, shownWidth, shownHeight])
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => setSaid(''), 1200)
    return () => clearTimeout(timer)
  }, [said])

  const toPicture = (event: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale }
  }
  const down = (index: number) => (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = toPicture(event)
    grab.current = { index, dx: quad[index].x - at.x, dy: quad[index].y - at.y }
  }
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const held = grab.current
    if (!held || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const at = toPicture(event)
    onMove(held.index, { x: at.x + held.dx, y: at.y + held.dy })
  }
  const up = () => { grab.current = null }
  const key = (index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = Math.max(1, Math.round(Math.max(width, height) / 300)) * (event.shiftKey ? 10 : 1)
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
    if (!delta) return
    event.preventDefault()
    onMove(index, { x: quad[index].x + delta[0], y: quad[index].y + delta[1] })
    setSaid(t.pages.scan.cornerMoved(t.pages.scan.corner[index]))
  }
  const points = quad.map(p => `${p.x * scale},${p.y * scale}`).join(' ')

  return (
    <div ref={wrap} className="corner-editor">
      {scale > 0 && (
        <div className="corner-stage" style={{ width: shownWidth, height: shownHeight }}>
          <canvas ref={canvas} className="corner-picture" style={{ width: shownWidth, height: shownHeight }} aria-hidden="true" />
          <svg className="corner-overlay" width={shownWidth} height={shownHeight} aria-hidden="true">
            <path className="corner-outside" fillRule="evenodd" d={`M0 0H${shownWidth}V${shownHeight}H0Z M${points.replaceAll(' ', ' L')}Z`} />
            <polygon className="corner-edge" points={points} />
          </svg>
          {quad.map((p, index) => (
            <button key={index} type="button" className="corner-handle" style={{ left: p.x * scale, top: p.y * scale }}
              aria-label={`${t.pages.scan.corner[index]}. ${t.pages.scan.cornerHint}`}
              onPointerDown={down(index)} onPointerMove={move} onPointerUp={up} onLostPointerCapture={up} onKeyDown={key(index)}>
              <span className="corner-dot" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      <p className="visually-hidden" aria-live="polite">{said}</p>
    </div>
  )
}
