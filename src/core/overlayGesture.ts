// Moving overlays by hand (framework-free, ADR-004): arrow keys mean the same on every overlay. Drags: objectDrag.ts.
import type { PointerSample } from './objectDrag'

/** Degrees of the pointer around a center, for rotation handles. */
export const pointerAngle = (center: { x: number; y: number }, sample: PointerSample) =>
  Math.atan2(sample.clientY - center.y, sample.clientX - center.x) * 180 / Math.PI

interface KeyPress { key: string; shiftKey: boolean }
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

/** Page points for an arrow key, y upwards. Null for any other key. */
export function arrowStep({ key, shiftKey }: KeyPress) {
  const direction = ARROWS[key]
  if (!direction) return null
  const size = shiftKey ? 10 : 1
  return { dx: direction[0] * size, dy: direction[1] * size }
}

/** Degrees for an arrow key on a rotation handle. Null for any other key. */
export function arrowTurn({ key, shiftKey }: KeyPress) {
  if (!ARROWS[key]) return null
  return (key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : 1) * (shiftKey ? 15 : 1)
}
