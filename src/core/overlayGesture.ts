// Moving overlays by hand (framework-free, ADR-004): arrow keys mean the same on every overlay. Drags: objectDrag.ts.
import type { PointerSample } from './objectDrag'
import { nudgeOverlay, type Command } from './commands'
import { imageGeometry, moveImage, type Bounds } from './images/geometry'
import { isComment, isImage, isShape, isTextbox, type Overlay } from './model'
import { moveComment } from './comments'
import { moveShape, shapeGeometry } from './shapes'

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

const clamp = (value: number, high: number) => Math.max(0, Math.min(high, value))

/** The text can run past the page; its anchor stays on it. */
export function moveTextbox(box: { x: number; y: number }, dx: number, dy: number, page: Bounds) {
  return { x: clamp(box.x + dx, page.width), y: clamp(box.y + dy, page.height) }
}

/** The command for moving an overlay by keyboard. Null when it cannot move any further. */
export function nudgeCommand(overlay: Overlay, { dx, dy }: { dx: number; dy: number }, page: Bounds): Command | null {
  const moved = <T extends { x: number; y: number }>(before: T, next: T) =>
    next.x === before.x && next.y === before.y ? null : nudgeOverlay(overlay.id, before, next)
  if (isImage(overlay)) {
    const before = imageGeometry(overlay)
    return moved(before, moveImage(before, dx, dy, page))
  }
  if (isShape(overlay)) {
    const before = shapeGeometry(overlay)
    return moved(before, moveShape(before, dx, dy, page))
  }
  if (isComment(overlay)) return moved({ x: overlay.x, y: overlay.y }, moveComment(overlay, dx, dy, page))
  return isTextbox(overlay) ? moved({ x: overlay.x, y: overlay.y }, moveTextbox(overlay, dx, dy, page)) : null
}
