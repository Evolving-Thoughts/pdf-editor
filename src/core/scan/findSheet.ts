// Where the sheet is in a photo, and how far a scanned page is turned (T39.10). Own small code instead of OpenCV.js: grey values,
// a threshold, the largest light region, its hull and the largest quad in it, refined by fitting a line to each edge.
// For pages that are already scans (the sheet fills the picture) the turn of the text lines is measured instead.
import { convexHull, distance, fitLine, fullQuad, intersect, isConvexQuad, largestQuad, orderCorners, polygonArea, type Point, type Quad } from './geometry'
import { blur, fillHoles, grayOf, largestRegion, otsu, shrink, type Gray, type Rgba } from './raster'

/** What the analysis found; `quad` is always usable as the corners to start from. */
export type CornerGuess =
  /** The sheet's edges were found. */
  | { kind: 'sheet'; quad: Quad }
  /** A scan turned by `degrees` (clockwise); the quad is the straight page inside it. */
  | { kind: 'skew'; quad: Quad; degrees: number }
  /** Nothing found: the whole picture. */
  | { kind: 'none'; quad: Quad }

/** How large the picture is looked at: enough for the edges, fast in a worker. */
const ANALYSIS_SIDE = 400

/** The sheet in a photo: the largest light region with four clear edges, else the whole picture. */
export function findSheet(image: Rgba): CornerGuess {
  const whole: CornerGuess = { kind: 'none', quad: fullQuad(image.width, image.height) }
  const { gray: small, factor } = shrink(grayOf(image), ANALYSIS_SIDE)
  const { width, height } = small
  if (width < 16 || height < 16) return whole
  const soft = blur(small, 2), threshold = otsu(soft)
  const mask = new Uint8Array(width * height)
  let light = 0, lightSum = 0, darkSum = 0
  for (let i = 0; i < mask.length; i++) {
    if (soft.data[i] > threshold) { mask[i] = 1; light++; lightSum += soft.data[i] } else darkSum += soft.data[i]
  }
  const dark = mask.length - light
  // A sheet stands out from what lies under it; without contrast there is nothing to find.
  if (!light || !dark || lightSum / light - darkSum / dark < 30) return whole
  // What is dark and reaches the picture's edge lies around the sheet; everything else may be sheet, with its writing and boxes.
  const { region: biggest, size } = largestRegion(fillHoles(mask, width, height), width, height)
  const region = fillHoles(biggest, width, height)
  let area = 0
  for (const value of region) area += value
  if (size < 0.1 * mask.length || area > 0.92 * mask.length || touchedSides(region, width, height) >= 3) return whole

  const edge = boundary(region, width, height)
  const hull = convexHull(edge)
  const corners = largestQuad(hull)
  if (!corners) return whole
  const rough = orderCorners(corners)
  if (!isConvexQuad(rough) || polygonArea(rough) < 0.85 * area) return whole
  const refined = refine(rough, edge)
  // Pixel centres of the small picture, back in the original's pixels.
  const scaled = refined.map(p => ({
    x: Math.max(0, Math.min(image.width, (p.x + 0.5) * factor)),
    y: Math.max(0, Math.min(image.height, (p.y + 0.5) * factor)),
  }))
  const quad = orderCorners(scaled)
  return isConvexQuad(quad) ? { kind: 'sheet', quad } : whole
}

/** How many sides of the picture the region runs along for more than half their length. */
function touchedSides(region: Uint8Array, width: number, height: number): number {
  let top = 0, bottom = 0, left = 0, right = 0
  for (let x = 0; x < width; x++) { top += region[x]; bottom += region[(height - 1) * width + x] }
  for (let y = 0; y < height; y++) { left += region[y * width]; right += region[y * width + width - 1] }
  return [top / width, bottom / width, left / height, right / height].filter(share => share > 0.5).length
}

/** Pixels of the region with a neighbour outside it. */
function boundary(region: Uint8Array, width: number, height: number): Point[] {
  const points: Point[] = []
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!region[i]) continue
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1 || !region[i - 1] || !region[i + 1] || !region[i - width] || !region[i + width])
        points.push({ x, y })
    }
  return points
}

/** Each corner moved to where the lines fitted along its two edges meet; a corner whose lines do not hold stays. */
function refine(quad: Quad, edge: readonly Point[]): Quad {
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4], length = distance(a, b)
    if (length < 8) return null
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length
    const near = edge.filter(p => {
      const t = ((p.x - a.x) * ux + (p.y - a.y) * uy) / length
      const off = Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux)
      return t > 0.12 && t < 0.88 && off < 2.5
    })
    return near.length >= 6 ? fitLine(near) : null
  })
  const corners = quad.map((corner, i) => {
    const before = lines[(i + 3) % 4], after = lines[i]
    const meet = before && after ? intersect(before, after) : null
    return meet && distance(meet, corner) < 6 ? meet : corner
  })
  return [corners[0], corners[1], corners[2], corners[3]]
}

/**
 * How far the text lines of a scanned page are turned, in degrees clockwise (−10 to 10), by the angle at which the dark pixels
 * line up best in rows. 0 when there is too little writing or no clear answer.
 */
export function measureSkew(gray: Gray): number {
  const { gray: small } = shrink(gray, 1000)
  const threshold = otsu(small)
  const points: Point[] = []
  for (let y = 0; y < small.height; y++)
    for (let x = 0; x < small.width; x++) if (small.data[y * small.width + x] < threshold) points.push({ x, y })
  const share = points.length / small.data.length
  if (share < 0.002 || share > 0.4) return 0
  const step = Math.max(1, Math.floor(points.length / 60_000))
  const sample = points.filter((_, i) => i % step === 0)
  const rows = small.width + small.height
  const counts = new Float64Array(rows * 2)
  const score = (degrees: number) => {
    const a = degrees * Math.PI / 180, sin = Math.sin(a), cos = Math.cos(a)
    counts.fill(0)
    for (const p of sample) counts[Math.round(-p.x * sin + p.y * cos) + rows]++
    let sum = 0
    for (const c of counts) sum += c * c
    return sum
  }
  let best = 0, bestScore = score(0)
  const flat = bestScore
  for (let d = -10; d <= 10; d += 0.5) { const s = score(d); if (s > bestScore) { bestScore = s; best = d } }
  for (let d = best - 0.4; d <= best + 0.4; d += 0.1) { const s = score(d); if (s > bestScore) { bestScore = s; best = d } }
  if (bestScore < flat * 1.05) return 0
  return Math.round(best * 10) / 10
}

/** The straight page inside a picture turned by `degrees`: the turned rectangle, shrunk just enough to stay inside. */
export function skewQuad(width: number, height: number, degrees: number): Quad {
  const a = degrees * Math.PI / 180, sin = Math.abs(Math.sin(a)), cos = Math.cos(a)
  const fit = Math.min(1, width / (width * cos + height * sin), height / (width * sin + height * cos))
  const cx = width / 2, cy = height / 2, s = Math.sin(a), c = Math.cos(a)
  const turn = (p: Point) => {
    const x = (p.x - cx) * fit, y = (p.y - cy) * fit
    return { x: cx + x * c - y * s, y: cy + x * s + y * c }
  }
  const [tl, tr, br, bl] = fullQuad(width, height).map(turn)
  return [tl, tr, br, bl]
}

/**
 * Corners to start from. A photo (`photo`): the sheet, else the whole picture. A page of the document (`page`): a sheet that does
 * not fill it (a photo placed as a page), else the turn of its lines, else the whole page.
 */
export function guessCorners(image: Rgba, mode: 'photo' | 'page'): CornerGuess {
  const sheet = findSheet(image)
  if (mode === 'photo' || sheet.kind === 'sheet') return sheet
  const degrees = measureSkew(grayOf(image))
  if (Math.abs(degrees) < 0.2) return sheet
  return { kind: 'skew', quad: skewQuad(image.width, image.height, degrees), degrees }
}
