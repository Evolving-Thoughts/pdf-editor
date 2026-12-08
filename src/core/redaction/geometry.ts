/** Geometry for the redaction verifier: affine matrices (PDF row-vector order) and strict overlap tests. */
export type Matrix = readonly [number, number, number, number, number, number]
export type Point = readonly [number, number]
/** Axis-aligned box in default user space. */
export interface Box { x0: number; y0: number; x1: number; y1: number }

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
/** `m` first, then `n`: a point maps as p · m · n. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]
}
export function apply(m: Matrix, x: number, y: number): Point { return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]] }
export function invert(m: Matrix): Matrix | undefined {
  const det = m[0] * m[3] - m[1] * m[2]
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return undefined
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]
}
export function boundsOf(points: readonly Point[]): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const [x, y] of points) { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y) }
  return box
}
export const boxCorners = (b: Box): Point[] => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]

function overlapOn(axis: Point, a: readonly Point[], b: readonly Point[]) {
  const project = (pts: readonly Point[]) => pts.map(p => p[0] * axis[0] + p[1] * axis[1])
  const pa = project(a), pb = project(b)
  return Math.min(...pa) < Math.max(...pb) && Math.max(...pa) > Math.min(...pb)
}
/**
 * Strict overlap of a convex polygon (also a segment or a point) with a box:
 * touching an edge is not an overlap, a degenerate shape inside the box is.
 */
export function hits(shape: readonly Point[], box: Box): boolean {
  if (!shape.length || shape.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return true
  const xs = shape.map(p => p[0]), ys = shape.map(p => p[1])
  if (!(Math.min(...xs) < box.x1 && Math.max(...xs) > box.x0 && Math.min(...ys) < box.y1 && Math.max(...ys) > box.y0)) return false
  const corners = boxCorners(box)
  for (let i = 0; i < shape.length; i++) {
    const p = shape[i], q = shape[(i + 1) % shape.length], dx = q[0] - p[0], dy = q[1] - p[1]
    if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) continue
    if (!overlapOn([-dy, dx], shape, corners)) return false
  }
  return true
}

/** Areas are tested slightly shrunk, so a piece that ends exactly on the edge is not a finding. */
export const EDGE_TOLERANCE = 0.01
export interface PageFrame { box: Box; rotation: number; unit: number }
/**
 * An area in page display coordinates (as `Redaction`: points × UserUnit,
 * origin bottom left of the shown page, after /Rotate) in default user space.
 */
export function areaInUserSpace(area: { x: number; y: number; width: number; height: number }, frame: PageFrame): Box {
  const w = frame.box.x1 - frame.box.x0, h = frame.box.y1 - frame.box.y0
  const toUser = (dx: number, dy: number): Point => {
    const x = dx / frame.unit, y = dy / frame.unit
    const [u, v] = frame.rotation === 90 ? [w - y, x] : frame.rotation === 180 ? [w - x, h - y] : frame.rotation === 270 ? [y, h - x] : [x, y]
    return [frame.box.x0 + u, frame.box.y0 + v]
  }
  const b = boundsOf([toUser(area.x, area.y), toUser(area.x + area.width, area.y + area.height)])
  return { x0: b.x0 + EDGE_TOLERANCE, y0: b.y0 + EDGE_TOLERANCE, x1: b.x1 - EDGE_TOLERANCE, y1: b.y1 - EDGE_TOLERANCE }
}

/** Splits a cubic Bézier into line pieces no farther than `flatness` from the curve. */
export function flattenCurve(p0: Point, p1: Point, p2: Point, p3: Point, flatness = 0.02, depth = 0): Point[] {
  const distance = (p: Point) => {
    const dx = p3[0] - p0[0], dy = p3[1] - p0[1], len = Math.hypot(dx, dy)
    return len < 1e-9 ? Math.hypot(p[0] - p0[0], p[1] - p0[1]) : Math.abs((p[0] - p0[0]) * dy - (p[1] - p0[1]) * dx) / len
  }
  if (depth >= 18 || Math.max(distance(p1), distance(p2)) <= flatness) return [p0, p3]
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p3), d = mid(a, b), e = mid(b, c), m = mid(d, e)
  return [...flattenCurve(p0, a, d, m, flatness, depth + 1), ...flattenCurve(m, e, c, p3, flatness, depth + 1).slice(1)]
}
