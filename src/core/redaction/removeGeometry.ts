/** Geometry of the remover (own code path, not shared with the verifier). Matrices in PDF row-vector order. */
import { PDFName, PDFNumber, type PDFPageLeaf } from 'pdf-lib'
import { fallback } from './removePlan'

export type Matrix = readonly [number, number, number, number, number, number]
export type Point = readonly [number, number]
export interface Box { x0: number; y0: number; x1: number; y1: number }

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
/** First `a`, compose `b`. */
export const compose = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
]
export const map = (m: Matrix, x: number, y: number): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y]
export function inverse(m: Matrix): Matrix | undefined {
  const det = m[0] * m[3] - m[1] * m[2]
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return undefined
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]
}
export function boundsOf(points: readonly Point[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  return { x0, y0, x1, y1 }
}
export const corners = (b: Box): Point[] => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]
export const quad = (m: Matrix, b: Box): Point[] => corners(b).map(([x, y]) => map(m, x, y))
export const grow = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by })
export const meet = (a: Box | undefined, b: Box): Box => a ? { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) } : b
/** Largest stretch a matrix applies to a length (for line widths). */
export const stretch = (m: Matrix) => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]))

/**
 * Does a convex shape (polygon, segment or point) overlap the box? Touching an
 * edge does not count. Anything not finite counts as an overlap (fail closed).
 */
export function overlaps(shape: readonly Point[], box: Box): boolean {
  if (!shape.length || shape.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return true
  const b = boundsOf(shape)
  if (!(b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0)) return false
  const rect = corners(box)
  for (let i = 0; i < shape.length; i++) {
    const [px, py] = shape[i], [qx, qy] = shape[(i + 1) % shape.length], ax = py - qy, ay = qx - px
    if (Math.abs(ax) < 1e-12 && Math.abs(ay) < 1e-12) continue
    let s0 = Infinity, s1 = -Infinity, r0 = Infinity, r1 = -Infinity
    for (const [x, y] of shape) { const v = x * ax + y * ay; s0 = Math.min(s0, v); s1 = Math.max(s1, v) }
    for (const [x, y] of rect) { const v = x * ax + y * ay; r0 = Math.min(r0, v); r1 = Math.max(r1, v) }
    if (!(s0 < r1 && s1 > r0)) return false
  }
  return true
}

/** Splits a cubic Bézier into line pieces within `tolerance` of the curve. */
export function flatten(p0: Point, p1: Point, p2: Point, p3: Point, tolerance: number, depth = 0): Point[] {
  const far = (p: Point) => {
    const dx = p3[0] - p0[0], dy = p3[1] - p0[1], len = Math.hypot(dx, dy)
    return len < 1e-9 ? Math.hypot(p[0] - p0[0], p[1] - p0[1]) : Math.abs((p[0] - p0[0]) * dy - (p[1] - p0[1]) * dx) / len
  }
  if (depth >= 16 || Math.max(far(p1), far(p2)) <= tolerance) return [p0, p3]
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p3), d = mid(a, b), e = mid(b, c), m = mid(d, e)
  return [...flatten(p0, a, d, m, tolerance, depth + 1), ...flatten(m, e, c, p3, tolerance, depth + 1).slice(1)]
}

/** A redaction area as the app stores it: page display coordinates (points × UserUnit, origin bottom left, after /Rotate). */
export interface RemovalArea { pageIndex: number; x: number; y: number; width: number; height: number; fill: 'black' | 'white' }

/** The area in default user space of its page. */
export function userBox(area: RemovalArea, page: PDFPageLeaf, mediaBox: Box, cropBox: Box, rotation: number): Box {
  const shown = meet(mediaBox, cropBox), frame = shown.x1 > shown.x0 && shown.y1 > shown.y0 ? shown : mediaBox
  const unitValue = page.lookup(PDFName.of('UserUnit')), unit = unitValue instanceof PDFNumber && unitValue.asNumber() > 0 ? unitValue.asNumber() : 1
  const w = frame.x1 - frame.x0, h = frame.y1 - frame.y0, turn = ((rotation % 360) + 360) % 360
  const toUser = (dx: number, dy: number): Point => {
    const x = dx / unit, y = dy / unit
    const [u, v] = turn === 90 ? [w - y, x] : turn === 180 ? [w - x, h - y] : turn === 270 ? [y, h - x] : [x, y]
    return [frame.x0 + u, frame.y0 + v]
  }
  return boundsOf([toUser(area.x, area.y), toUser(area.x + area.width, area.y + area.height)])
}

/** PDF number without exponent, rounded to a millionth. */
export function pdfNumber(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 1e9) fallback('unknown-operator', 'Eine Zahl liegt außerhalb der Grenzen.')
  const text = value.toFixed(6).replace(/\.?0+$/, '')
  return text === '-0' ? '0' : text
}
