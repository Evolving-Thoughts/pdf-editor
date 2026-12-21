/**
 * Paths under an area (T26.3): strokes are cut at the area (lines exactly, curves by
 * de Casteljau subdivision into exact sub-curves), filled axis-aligned rectangles
 * are split into up to four rectangles per area, shapes wholly inside an area are
 * dropped. A filled free-form shape across the border falls back. All geometry in
 * device space; the result is written back in the path's own user space.
 */
import { boundsOf, inverse, map, overlaps, pdfNumber, stretch, type Box, type Matrix, type Point } from './removeGeometry'
import { fallback } from './removePlan'
import { msg } from '../../i18n'

type Segment = { kind: 'l'; p: Point } | { kind: 'c'; p1: Point; p2: Point; p3: Point }
/** One subpath as built by the content, in device space, with the source text range of its operators. */
export interface Subpath { start: Point; segs: Segment[]; closed: boolean; rect: boolean; implicit: boolean; from: number; to: number }
interface PaintedPath { subs: readonly Subpath[]; source: string; fill: boolean; stroke: boolean; closing: boolean; evenOdd: boolean; ctm: Matrix; dashed: boolean }

/** How far outside an area a cut is made, so the verifier (area shrunk by 0.01 pt, curves flattened to 0.02 pt) sees nothing inside. */
export const CUT_MARGIN = 0.015
const MIN_PIECE = 0.02

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
type Cubic = [Point, Point, Point, Point]
function split(c: Cubic, t: number): [Cubic, Cubic] {
  const a = lerp(c[0], c[1], t), b = lerp(c[1], c[2], t), d = lerp(c[2], c[3], t), e = lerp(a, b, t), f = lerp(b, d, t), m = lerp(e, f, t)
  return [[c[0], a, e, m], [m, f, d, c[3]]]
}
function subCurve(c: Cubic, t0: number, t1: number): Cubic {
  const left = t1 < 1 ? split(c, t1)[0] : c
  return t0 > 0 ? split(left, t0 / t1)[1] : left
}
const inside = (p: Point, b: Box) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1

/** The polyline of a subpath (curves flattened), closed when asked. */
function polyline(sub: Subpath, close: boolean): Point[] {
  const pts: Point[] = [sub.start]
  let last = sub.start
  for (const s of sub.segs) {
    if (s.kind === 'l') pts.push(s.p)
    else { for (let k = 1; k <= 16; k++) pts.push(subCurve([last, s.p1, s.p2, s.p3], 0, k / 16)[3]) }
    last = s.kind === 'l' ? s.p : s.p3
  }
  if (close && pts.length > 1) pts.push(sub.start)
  return pts
}
export const pointsOf = (subs: readonly Subpath[]) => subs.flatMap(s => polyline(s, false))
/** Start, end and control points: a subpath lies in a box when all of them do. */
const controlPoints = (sub: Subpath): Point[] => [sub.start, ...sub.segs.flatMap(s => s.kind === 'l' ? [s.p] : [s.p1, s.p2, s.p3])]
function curveHits(c: Cubic, boxes: readonly Box[], depth = 0): boolean {
  if (!boxes.some(b => overlaps(c, b))) return false
  const b = boundsOf(c)
  if (depth > 40 || Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < MIN_PIECE) return true
  const [l, r] = split(c, 0.5)
  return curveHits(l, boxes, depth + 1) || curveHits(r, boxes, depth + 1)
}
function touches(sub: Subpath, close: boolean, boxes: readonly Box[]): boolean {
  if (!sub.segs.length) return boxes.some(b => overlaps([sub.start], b))
  let last = sub.start
  for (const s of sub.segs) {
    if (s.kind === 'l' ? boxes.some(b => overlaps([last, s.p], b)) : curveHits([last, s.p1, s.p2, s.p3], boxes)) return true
    last = s.kind === 'l' ? s.p : s.p3
  }
  return close && boxes.some(b => overlaps([last, sub.start], b))
}

type Interval = [number, number]
/** [0, 1] minus the parameter ranges inside any box (Liang–Barsky). */
function keptOfLine(a: Point, b: Point, boxes: readonly Box[]): Interval[] {
  const cuts: Interval[] = []
  for (const box of boxes) {
    let t0 = 0, t1 = 1
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const clip = (p: number, q: number) => {
      if (Math.abs(p) < 1e-15) return q >= 0
      const r = q / p
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r }
      return true
    }
    if (clip(-dx, a[0] - box.x0) && clip(dx, box.x1 - a[0]) && clip(-dy, a[1] - box.y0) && clip(dy, box.y1 - a[1]) && t1 > t0) cuts.push([t0, t1])
  }
  return complement(cuts)
}
function keptOfCurve(c: Cubic, boxes: readonly Box[]): Interval[] {
  const kept: Interval[] = []
  const visit = (part: Cubic, t0: number, t1: number, depth: number) => {
    if (!boxes.some(b => overlaps(part, b))) { kept.push([t0, t1]); return }
    if (boxes.some(b => part.every(p => inside(p, b)))) return
    const b = boundsOf(part)
    if (depth > 40 || Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < MIN_PIECE) return
    const [l, r] = split(part, 0.5), mid = (t0 + t1) / 2
    visit(l, t0, mid, depth + 1); visit(r, mid, t1, depth + 1)
  }
  visit(c, 0, 1, 0)
  const merged: Interval[] = []
  for (const k of kept) { const last = merged[merged.length - 1]; if (last && Math.abs(last[1] - k[0]) < 1e-12) last[1] = k[1]; else merged.push([...k]) }
  return merged
}
function complement(cuts: Interval[]): Interval[] {
  cuts.sort((x, y) => x[0] - y[0])
  const kept: Interval[] = []
  let at = 0
  for (const [a, b] of cuts) { if (a > at) kept.push([at, a]); at = Math.max(at, b) }
  if (at < 1) kept.push([at, 1])
  return kept
}

interface Piece { from: Point; seg: Segment; whole: Cubic | [Point, Point]; t0: number; t1: number; index: number }
/** The strokes of one subpath that remain, as text in user space; undefined when nothing was cut. */
function cutStroke(sub: Subpath, close: boolean, boxes: readonly Box[], user: (p: Point) => string): string | undefined {
  if (!sub.segs.length) return boxes.some(b => inside(sub.start, b)) ? '' : undefined
  const segs: { from: Point; seg: Segment }[] = []
  let last = sub.start
  for (const seg of sub.segs) { segs.push({ from: last, seg }); last = seg.kind === 'l' ? seg.p : seg.p3 }
  if (close && Math.hypot(last[0] - sub.start[0], last[1] - sub.start[1]) > 1e-9) segs.push({ from: last, seg: { kind: 'l', p: sub.start } })
  const runs: Piece[][] = []
  let full = true
  segs.forEach(({ from, seg }, index) => {
    const whole: Cubic | [Point, Point] = seg.kind === 'l' ? [from, seg.p] : [from, seg.p1, seg.p2, seg.p3]
    const kept = seg.kind === 'l' ? keptOfLine(from, seg.p, boxes) : keptOfCurve(whole as Cubic, boxes)
    if (kept.length !== 1 || kept[0][0] !== 0 || kept[0][1] !== 1) full = false
    for (const [t0, t1] of kept) {
      const run = runs[runs.length - 1], prev = run?.[run.length - 1]
      const piece = { from, seg, whole, t0, t1, index }
      if (prev && prev.t1 === 1 && t0 === 0 && prev.index === index - 1) run.push(piece); else runs.push([piece])
    }
  })
  if (full) return undefined
  if (close && runs.length > 1) {
    const first = runs[0], lastRun = runs[runs.length - 1], end = lastRun[lastRun.length - 1]
    if (first[0].index === 0 && first[0].t0 === 0 && end.index === segs.length - 1 && end.t1 === 1) runs[0] = [...runs.pop()!, ...first]
  }
  const out: string[] = []
  for (const run of runs) {
    const pointAt = (p: Piece, t: number) => p.whole.length === 2 ? lerp(p.whole[0], p.whole[1], t) : subCurve(p.whole, 0, t)[3]
    const startPoint = pointAt(run[0], run[0].t0)
    let length = 0, cursor = startPoint
    const parts = [`${user(startPoint)} m`]
    for (const p of run) {
      if (p.whole.length === 2) { const end = pointAt(p, p.t1); parts.push(`${user(end)} l`); length += Math.hypot(end[0] - cursor[0], end[1] - cursor[1]); cursor = end }
      else { const c = subCurve(p.whole, p.t0, p.t1); parts.push(`${user(c[1])} ${user(c[2])} ${user(c[3])} c`); length += Math.hypot(c[3][0] - cursor[0], c[3][1] - cursor[1]) + Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]); cursor = c[3] }
    }
    if (length > 1e-6) out.push(parts.join(' '))
  }
  return out.join('\n')
}

/** The device box of a subpath that is an axis-aligned rectangle (from re, or four lines), else undefined. */
function rectangle(sub: Subpath, close: boolean): Box | undefined {
  if (sub.segs.some(s => s.kind !== 'l') || !(sub.closed || close)) return undefined
  const pts = [sub.start, ...sub.segs.map(s => (s as { p: Point }).p)]
  const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9
  if (pts.length === 5 && same(pts[4], pts[0])) pts.pop()
  if (pts.length !== 4) return undefined
  let horizontal = 0, vertical = 0
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4], h = Math.abs(a[1] - b[1]) < 1e-9, v = Math.abs(a[0] - b[0]) < 1e-9
    if (h === v) return undefined
    if (h) horizontal |= 1 << (i % 2); else vertical |= 1 << (i % 2)
  }
  return horizontal && vertical && (horizontal ^ vertical) === 3 ? boundsOf(pts) : undefined
}
function subtract(box: Box, holes: readonly Box[]): Box[] {
  let pieces = [box]
  for (const g of holes) {
    pieces = pieces.flatMap(p => {
      if (!(p.x0 < g.x1 && p.x1 > g.x0 && p.y0 < g.y1 && p.y1 > g.y0)) return [p]
      const y0 = Math.max(p.y0, g.y0), y1 = Math.min(p.y1, g.y1)
      return [{ ...p, y1: g.y0 }, { ...p, y0: g.y1 }, { x0: p.x0, x1: g.x0, y0, y1 }, { x0: g.x1, x1: p.x1, y0, y1 }]
        .filter(q => q.x1 - q.x0 > 1e-9 && q.y1 - q.y0 > 1e-9)
    })
  }
  return pieces
}

/**
 * The replacement for a painted path whose subpaths touch an area (`boxes` already
 * grown by CUT_MARGIN), with the number of touched subpaths; undefined when none does.
 */
export function cutPath(path: PaintedPath, boxes: readonly Box[]): { text: string; count: number } | undefined {
  const { subs, fill, stroke, closing } = path
  const hit = subs.map(sub => touches(sub, sub.closed || fill || closing, boxes))
  if (!hit.some(Boolean)) return undefined
  if (stroke && path.dashed) fallback('filled-path-crossing', msg('redaction.content.dashedLineTouchesArea'))
  const inv = inverse(path.ctm)
  if (!inv || stretch(path.ctm) * 1e-6 > 0.002) return fallback('filled-path-crossing', msg('redaction.content.drawingCannotWrittenBackPreciselyEnough'))
  const user = (p: Point) => { const [x, y] = map(inv, p[0], p[1]); return `${pdfNumber(x)} ${pdfNumber(y)}` }
  const original = (sub: Subpath, close: boolean) => `${sub.implicit ? `${user(sub.start)} m ` : ''}${path.source.slice(sub.from, sub.to)}${close && !sub.closed ? ' h' : ''}`
  const fills: string[] = [], strokes: string[] = []
  let count = 0
  subs.forEach((sub, i) => {
    let changed = false
    if (fill) {
      if (!hit[i]) fills.push(original(sub, false))
      else {
        const box = rectangle(sub, true)
        if (box) {
          // Corners mapped one by one: the pieces stay exact under any matrix.
          for (const p of subtract(box, boxes)) fills.push(`${user([p.x0, p.y0])} m ${user([p.x1, p.y0])} l ${user([p.x1, p.y1])} l ${user([p.x0, p.y1])} l h`)
        } else if (!boxes.some(b => controlPoints(sub).every(p => inside(p, b)))) fallback('filled-path-crossing', msg('redaction.content.filledShapeCrossesEdgeArea'))
        changed = true
      }
    }
    if (stroke) {
      const close = sub.closed || closing, cut = hit[i] ? cutStroke(sub, close, boxes, user) : undefined
      if (cut === undefined) strokes.push(original(sub, closing))
      else { if (cut) strokes.push(cut); changed = true }
    }
    if (changed) count++
  })
  if (!count) return undefined
  if (fill && subs.length > 1) {
    const bounds = subs.map(s => boundsOf(polyline(s, true)))
    for (let a = 0; a < bounds.length; a++) for (let b = a + 1; b < bounds.length; b++)
      if (bounds[a].x0 < bounds[b].x1 && bounds[a].x1 > bounds[b].x0 && bounds[a].y0 < bounds[b].y1 && bounds[a].y1 > bounds[b].y0) fallback('filled-path-crossing', msg('redaction.content.overlappingPartsDependOnFillRule'))
  }
  const parts: string[] = []
  if (fill && fills.length) parts.push(`${fills.join('\n')} ${path.evenOdd ? 'f*' : 'f'}`)
  if (stroke && strokes.length) parts.push(`${strokes.join('\n')} S`)
  return { text: parts.join('\n'), count }
}

/**
 * A clipping path that touches an area becomes its region minus the areas (the
 * region outside stays exactly as it was; inside an area nothing is visible any
 * more); undefined when it touches none. Text to put before `W n`.
 */
export function cutClip(path: PaintedPath, boxes: readonly Box[]): { text: string; count: number } | undefined {
  const cut = cutPath({ ...path, fill: true, stroke: false, closing: false }, boxes)
  if (!cut) return undefined
  if (cut.text) return { text: cut.text.replace(/ f\*?$/, ''), count: cut.count }
  // Nothing of the region is left: an empty clip, placed outside every area.
  const inv = inverse(path.ctm)!, [x, y] = map(inv, Math.min(...boxes.map(b => b.x0)) - 1, Math.min(...boxes.map(b => b.y0)) - 1)
  return { text: `${pdfNumber(x)} ${pdfNumber(y)} 0 0 re`, count: cut.count }
}
