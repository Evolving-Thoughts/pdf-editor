/** Geometry of the page content analysis: text and graphics matrices, and boxes in the page's source user space. */
export type Matrix = [number, number, number, number, number, number]
export interface Rect {
  left: number
  right: number
  bottom: number
  top: number
  /** Painted path or annotation that may mark text (background, underline, link). */
  decor?: boolean
  /** An applied redaction (`PageBounds.keepOut`): said as such when text would touch it. */
  keep?: boolean
}
export const identity = (): Matrix => [1, 0, 0, 1, 0, 0]
export const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
/** Word and other writers squeeze text width by fractions of a percent (Tm 0.9996 0 0 1). */
const MAX_SQUEEZE = 0.01
/**
 * Page scale of an unrotated, unmirrored text matrix product: the horizontal
 * factor, which every advance, kern and width uses. The height may differ by up
 * to MAX_SQUEEZE; rewritten lines keep the original matrix, so the squeeze stays.
 */
export function textScale(m: Matrix) {
  const s = m[0]
  return s > 1e-6 &&
    Math.abs(m[1]) <= 1e-6 * s &&
    Math.abs(m[2]) <= 1e-6 * s &&
    m[3] > 0 &&
    Math.abs(m[3] - s) <= MAX_SQUEEZE * s
    ? s
    : undefined
}
export const point = (m: Matrix, x: number, y: number) => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]
export const box = (m: Matrix, x: number, y: number, w: number, h: number): Rect => {
  const pts = [
    point(m, x, y),
    point(m, x + w, y),
    point(m, x, y + h),
    point(m, x + w, y + h),
  ]
  return {
    left: Math.min(...pts.map((p) => p[0])),
    right: Math.max(...pts.map((p) => p[0])),
    bottom: Math.min(...pts.map((p) => p[1])),
    top: Math.max(...pts.map((p) => p[1])),
  }
}
export const pageRect = (b: { x: number; y: number; width: number; height: number }) => ({
  left: b.x,
  right: b.x + b.width,
  bottom: b.y,
  top: b.y + b.height,
})
