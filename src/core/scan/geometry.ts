// Plane geometry for scanning (T39.10): corners, hulls and the perspective map from a photographed sheet to a straight page.
// Framework-free (ADR-004); the field search of T39.4 can reuse the points, lines and hull from here.

export interface Point { x: number; y: number }
/** A sheet's corners in image pixels, in the order top left, top right, bottom right, bottom left. */
export type Quad = readonly [Point, Point, Point, Point]

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/** Area of a simple polygon (absolute value). */
export function polygonArea(points: readonly Point[]): number {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

/** Convex hull (monotone chain) without collinear points. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (sorted.length < 3) return sorted
  const lower: Point[] = [], upper: Point[] = []
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}

/** The largest quadrilateral with corners on a convex polygon: for each diagonal the farthest point on either side. */
export function largestQuad(hull: readonly Point[]): Point[] | null {
  const n = hull.length
  if (n < 4) return null
  let best = -1, quad: Point[] | null = null
  const triangle = (a: Point, b: Point, c: Point) => Math.abs(cross(a, b, c)) / 2
  for (let i = 0; i < n; i++) {
    for (let k = i + 2; k < n; k++) {
      if (i === 0 && k === n - 1) continue
      let left = -1, j = -1, right = -1, l = -1
      for (let m = i + 1; m < k; m++) { const area = triangle(hull[i], hull[m], hull[k]); if (area > left) { left = area; j = m } }
      for (let m = k + 1; m < n + i; m++) { const area = triangle(hull[i], hull[m % n], hull[k]); if (area > right) { right = area; l = m % n } }
      if (j < 0 || l < 0) continue
      if (left + right > best) { best = left + right; quad = [hull[i], hull[j], hull[k], hull[l]] }
    }
  }
  return quad
}

/** Four corners in reading order: top left, top right, bottom right, bottom left (as the image stands). */
export function orderCorners(points: readonly Point[]): Quad {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length, cy = points.reduce((s, p) => s + p.y, 0) / points.length
  // Clockwise around the centre in a y-down image, starting with the corner closest to the image's top left.
  const around = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
  let start = 0
  around.forEach((p, i) => { if (p.x + p.y < around[start].x + around[start].y) start = i })
  const ordered = [0, 1, 2, 3].map(i => around[(start + i) % 4])
  return [ordered[0], ordered[1], ordered[2], ordered[3]]
}

/** The whole image as a quad. */
export const fullQuad = (width: number, height: number): Quad =>
  [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }]

/** Corners that make a convex quadrilateral in the given order (no crossing, no fold). */
export function isConvexQuad(quad: Quad): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const c = cross(quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4])
    if (Math.abs(c) < 1e-9) return false
    const s = Math.sign(c)
    if (sign && s !== sign) return false
    sign = s
  }
  return true
}

/** A 3×3 projective map as nine numbers in row order (the last is 1). */
export type Homography = readonly number[]

/** The map that takes the four `from` points onto the four `to` points (an 8×8 linear system). */
export function homography(from: Quad, to: Quad): Homography {
  const a: number[][] = [], b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i], { x: u, y: v } = to[i]
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u)
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v)
  }
  return [...solve(a, b), 1]
}

export function project(h: Homography, p: Point): Point {
  const w = h[6] * p.x + h[7] * p.y + h[8]
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w }
}

/** Gauss-Jordan elimination with partial pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length, m = a.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let row = col + 1; row < n; row++) if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row
    if (Math.abs(m[pivot][col]) < 1e-12) throw new Error('degenerate corners')
    ;[m[col], m[pivot]] = [m[pivot], m[col]]
    for (let row = 0; row < n; row++) {
      if (row === col) continue
      const factor = m[row][col] / m[col][col]
      for (let k = col; k <= n; k++) m[row][k] -= factor * m[col][k]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

/** A line as a point on it and a unit direction. */
export interface Line { point: Point; dx: number; dy: number }

/** The best line through points (total least squares), or null without a spread. */
export function fitLine(points: readonly Point[]): Line | null {
  if (points.length < 2) return null
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length, cy = points.reduce((s, p) => s + p.y, 0) / points.length
  let sxx = 0, sxy = 0, syy = 0
  for (const p of points) { const x = p.x - cx, y = p.y - cy; sxx += x * x; sxy += x * y; syy += y * y }
  if (sxx + syy < 1e-9) return null
  const angle = Math.atan2(2 * sxy, sxx - syy) / 2
  return { point: { x: cx, y: cy }, dx: Math.cos(angle), dy: Math.sin(angle) }
}

export function intersect(a: Line, b: Line): Point | null {
  const det = a.dx * b.dy - a.dy * b.dx
  if (Math.abs(det) < 1e-6) return null
  const t = ((b.point.x - a.point.x) * b.dy - (b.point.y - a.point.y) * b.dx) / det
  return { x: a.point.x + t * a.dx, y: a.point.y + t * a.dy }
}
