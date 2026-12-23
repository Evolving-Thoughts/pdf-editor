/**
 * Paths under an area (T26.3): strokes are cut at the area (lines exactly, curves by
 * de Casteljau subdivision into exact sub-curves), filled shapes are clipped to the
 * rectangles around the areas, shapes wholly inside an area are dropped. All geometry in
 * device space; the result is written back in the path's own user space.
 */
import { boundsOf, grow, inverse, map, overlaps, pdfNumber, stretch, type Box, type Matrix, type Point } from './removeGeometry'
import { fallback } from './removePlan'
import { msg } from '../../i18n'

type Segment = { kind: 'l'; p: Point } | { kind: 'c'; p1: Point; p2: Point; p3: Point }
/** One subpath as built by the content, in device space, with the source text range of its operators. */
export interface Subpath { start: Point; segs: Segment[]; closed: boolean; rect: boolean; implicit: boolean; from: number; to: number }
interface PaintedPath { subs: readonly Subpath[]; source: string; fill: boolean; stroke: boolean; closing: boolean; evenOdd: boolean; ctm: Matrix; dash?: Dash
  /** The outline shows nothing of what lies under it. */
  solid?: boolean }
/** A dash pattern as the content sets it (lengths in user space); absent for a solid line. */
export interface Dash { array: readonly number[]; phase: number }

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
const controlPoints = (sub: { start: Point; segs: readonly Segment[] }): Point[] => [sub.start, ...sub.segs.flatMap(s => s.kind === 'l' ? [s.p] : [s.p1, s.p2, s.p3])]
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
/** The phase after `length`, within one repeat of the pattern: the whole sum would tell where the line starts under the area. */
function phaseAt({ array, phase }: Dash, length: number): number {
  const repeat = array.reduce((sum, v) => sum + v, 0) * (array.length % 2 ? 2 : 1)
  // Rounded as it is written, so a start one repeat further back cannot differ in the last digit.
  const rest = repeat > 0 ? Math.round((phase + length) % repeat * 1e4) / 1e4 : 0
  return rest < 0 ? rest + repeat : rest
}
/** The strokes of one subpath that remain, as text in user space; undefined when nothing was cut. */
function cutStroke(sub: Subpath, close: boolean, boxes: readonly Box[], user: (p: Point) => string, dash?: { pattern: Dash; length(a: Point, b: Point): number }): string | undefined {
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
  // A dashed line goes on where its pattern stands, after a gap within one straight stretch. Around a bend or in a curve that
  // would tell how long the hidden way was: from there on the pattern starts anew.
  let anew = false
  const phases = runs.map((run, k) => {
    const { index, t0, from } = run[0], last = k ? runs[k - 1][runs[k - 1].length - 1].index : 0
    if (!dash || !k && !index && !t0) return dash?.pattern.phase ?? 0
    anew ||= index !== last || segs.slice(0, index + 1).some(({ seg }) => seg.kind === 'c')
    return anew ? dash.pattern.phase : phaseAt(dash.pattern, segs.slice(0, index).reduce((sum, s) => sum + dash.length(s.from, endOf(s.seg)), 0) + dash.length(from, lerp(from, endOf(run[0].seg), t0)))
  })
  if (close && !dash && runs.length > 1) {
    const first = runs[0], lastRun = runs[runs.length - 1], end = lastRun[lastRun.length - 1]
    if (first[0].index === 0 && first[0].t0 === 0 && end.index === segs.length - 1 && end.t1 === 1) runs[0] = [...runs.pop()!, ...first]
  }
  const out: string[] = []
  for (const [n, run] of runs.entries()) {
    const pointAt = (p: Piece, t: number) => p.whole.length === 2 ? lerp(p.whole[0], p.whole[1], t) : subCurve(p.whole, 0, t)[3]
    const startPoint = pointAt(run[0], run[0].t0)
    let length = 0, cursor = startPoint
    const parts = [`${user(startPoint)} m`]
    for (const p of run) {
      if (p.whole.length === 2) { const end = pointAt(p, p.t1); parts.push(`${user(end)} l`); length += Math.hypot(end[0] - cursor[0], end[1] - cursor[1]); cursor = end }
      else { const c = subCurve(p.whole, p.t0, p.t1); parts.push(`${user(c[1])} ${user(c[2])} ${user(c[3])} c`); length += Math.hypot(c[3][0] - cursor[0], c[3][1] - cursor[1]) + Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]); cursor = c[3] }
    }
    if (length <= 1e-6) continue
    if (!dash) { out.push(parts.join(' ')); continue }
    out.push(`[${dash.pattern.array.map(pdfNumber).join(' ')}] ${pdfNumber(phases[n])} d ${parts.join(' ')} S`)
  }
  return out.join('\n')
}

type Chain = { start: Point; segs: Segment[] }
const endOf = (s: Segment): Point => s.kind === 'l' ? s.p : s.p3

/** Parameters where a cubic crosses the line `axis = limit`, ascending: bisection between the turning points of that coordinate. */
function crossings(c: Cubic, axis: 0 | 1, limit: number): number[] {
  const [a, b, d, e] = c.map(p => p[axis] - limit), at = (t: number) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * d + t * t * t * e }
  const qa = e - 3 * d + 3 * b - a, qb = 2 * (d - 2 * b + a), qc = b - a, root = Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))
  const turns = (Math.abs(qa) < 1e-12 ? [-qc / qb] : [(-qb - root) / (2 * qa), (-qb + root) / (2 * qa)]).filter(t => t > 0 && t < 1).sort((x, y) => x - y)
  const stops = [0, ...turns, 1], found: number[] = []
  for (let k = 0; k + 1 < stops.length; k++) {
    let lo = stops[k], hi = stops[k + 1]
    const from = at(lo), to = at(hi)
    if (from === 0 || (from < 0) === (to < 0)) continue
    for (let n = 0; n < 60; n++) { const mid = (lo + hi) / 2; if ((at(mid) < 0) === (from < 0)) lo = mid; else hi = mid }
    found.push((lo + hi) / 2)
  }
  return found
}
/**
 * The closed outline inside a half-plane (Sutherland–Hodgman, curves stay curves): what lies
 * beyond the line is replaced by the stretch of the line between leaving and coming back, so the
 * winding number of every point inside stays what it was, holes and overlaps included.
 */
function clipHalf(chain: Chain, axis: 0 | 1, limit: number, side: 1 | -1): Chain | undefined {
  const depth = (p: Point) => side * (p[axis] - limit), onLine = (p: Point): Point => axis ? [p[0], limit] : [limit, p[1]]
  let start: Point | undefined, cursor: Point | undefined
  const segs: Segment[] = []
  const reach = (p: Point) => { if (!cursor) start = p; else if (cursor[0] !== p[0] || cursor[1] !== p[1]) segs.push({ kind: 'l', p }); cursor = p }
  let last = chain.start
  const visit = (seg: Segment) => {
    const from = last, to = endOf(seg)
    last = to
    if (seg.kind === 'l') {
      const a = depth(from), b = depth(to)
      if (a >= 0) reach(from)
      if ((a >= 0) !== (b >= 0)) reach(onLine(lerp(from, to, a / (a - b))))
      if (b >= 0) reach(to)
      return
    }
    const cubic: Cubic = [from, seg.p1, seg.p2, seg.p3], depths = cubic.map(depth)
    if (depths.every(d => d < 0)) return
    if (depths.every(d => d >= 0)) { reach(from); segs.push(seg); cursor = to; return }
    const stops = [0, ...crossings(cubic, axis, limit), 1]
    for (let k = 0; k + 1 < stops.length; k++) {
      const [t0, t1] = [stops[k], stops[k + 1]]
      if (depth(subCurve(cubic, 0, (t0 + t1) / 2)[3]) < 0) continue
      const part = t0 === 0 && t1 === 1 ? cubic : subCurve(cubic, t0, t1), a = k ? onLine(part[0]) : part[0], b = k + 2 < stops.length ? onLine(part[3]) : to
      reach(a); segs.push({ kind: 'c', p1: part[1], p2: part[2], p3: b }); cursor = b
    }
  }
  chain.segs.forEach(visit)
  visit({ kind: 'l', p: chain.start })
  return start && segs.length ? { start, segs } : undefined
}
/** The part of a filled subpath inside a rectangle, as text; empty when nothing of it lies there. */
function clipTo(sub: Subpath, box: Box, user: (p: Point) => string): string {
  let chain: Chain | undefined = { start: sub.start, segs: sub.segs }
  for (const [axis, limit, side] of [[0, box.x0, 1], [0, box.x1, -1], [1, box.y0, 1], [1, box.y1, -1]] as const) chain = chain && clipHalf(chain, axis, limit, side)
  if (!chain) return ''
  // Only a run along the rectangle's edge: no area, unless the shape itself had none (a hairline drawn as a fill).
  const flat = (b: Box) => [b.x1 - b.x0 < 1e-9, b.y1 - b.y0 < 1e-9], own = flat(boundsOf(controlPoints(sub))), left = flat(boundsOf(controlPoints(chain)))
  if ((left[0] && !own[0]) || (left[1] && !own[1])) return ''
  return `${user(chain.start)} m ${chain.segs.map(s => s.kind === 'l' ? `${user(s.p)} l` : `${user(s.p1)} ${user(s.p2)} ${user(s.p3)} c`).join(' ')} h`
}
/** The box without the holes, as rectangles; with `lap` neighbours overlap by that much (for separately painted pieces, which would show a seam). */
function subtract(box: Box, holes: readonly Box[], lap = 0): Box[] {
  let pieces = [box]
  for (const g of holes) {
    pieces = pieces.flatMap(p => {
      if (!(p.x0 < g.x1 && p.x1 > g.x0 && p.y0 < g.y1 && p.y1 > g.y0)) return [p]
      const y0 = Math.max(p.y0, g.y0 - lap), y1 = Math.min(p.y1, g.y1 + lap)
      return [{ ...p, y1: g.y0 }, { ...p, y0: g.y1 }, { x0: p.x0, x1: g.x0, y0, y1 }, { x0: g.x1, x1: p.x1, y0, y1 }]
        .filter(q => q.x1 - q.x0 > 1e-9 && q.y1 - q.y0 > 1e-9)
    })
  }
  return pieces
}

/** Writes device points in the user space of `ctm`; falls back where the written digits would move them visibly. */
export function userSpace(ctm: Matrix): { inv: Matrix; user(p: Point): string } {
  const inv = inverse(ctm)
  if (!inv || stretch(ctm) * 1e-6 > 0.002) return fallback('filled-path-crossing', msg('redaction.content.drawingCannotWrittenBackPreciselyEnough'))
  return { inv, user: p => { const [x, y] = map(inv, p[0], p[1]); return `${pdfNumber(x)} ${pdfNumber(y)}` } }
}
/** How far separately painted pieces overlap, so no seam shows between them (only for opaque paint). */
const LAP = 0.5
export const pieceOutline = (b: Box, user: (p: Point) => string) => `${user([b.x0, b.y0])} m ${user([b.x1, b.y0])} l ${user([b.x1, b.y1])} l ${user([b.x0, b.y1])} l h`
export const lappedPieces = (region: Box, boxes: readonly Box[]) => subtract(region, boxes, LAP)
/** A shape filled with a gradient, painted piece by piece around the areas: no piece spans an area any more. */
export function fillAround(path: PaintedPath, boxes: readonly Box[]): string {
  const { user } = userSpace(path.ctm)
  return lappedPieces(grow(boundsOf(path.subs.flatMap(controlPoints)), 1), boxes).map(box => path.subs.map(sub => clipTo(sub, box, user)).filter(Boolean).join('\n'))
    .filter(Boolean).map(piece => `${piece} ${path.evenOdd ? 'f*' : 'f'}`).join('\n')
}

/**
 * The replacement for a painted path whose subpaths touch an area (`boxes` already
 * grown by CUT_MARGIN), with the number of touched subpaths; undefined when none does.
 */
export function cutPath(path: PaintedPath, boxes: readonly Box[]): { text: string; count: number } | undefined {
  const { subs, fill, stroke, closing } = path
  // `s` and `b` close the last part of the path only.
  const closes = (index: number) => closing && index === subs.length - 1
  const hit = subs.map((sub, i) => touches(sub, sub.closed || fill || closes(i), boxes))
  if (!hit.some(Boolean)) return undefined
  // Each part is drawn on its own then: where two cross, a see-through line would show twice.
  if (stroke && path.dash && subs.length > 1 && !path.solid) fallback('filled-path-crossing', msg('redaction.content.dashedLineTouchesArea'))
  const { inv, user } = userSpace(path.ctm)
  const dash = path.dash && { pattern: path.dash, length: (a: Point, b: Point) => { const p = map(inv, a[0], a[1]), q = map(inv, b[0], b[1]); return Math.hypot(q[0] - p[0], q[1] - p[1]) } }
  const original = (sub: Subpath, close: boolean) => `${sub.implicit ? `${user(sub.start)} m ` : ''}${path.source.slice(sub.from, sub.to)}${close && !sub.closed ? ' h' : ''}`
  const fills: string[] = [], strokes: string[] = []
  let count = 0, shifted = false
  subs.forEach((sub, i) => {
    let changed = false
    if (fill) {
      if (!hit[i]) fills.push(original(sub, false))
      else {
        // Every subpath on its own: outside the areas its pieces wind around each point as often as it did, so any fill rule still holds.
        for (const box of subtract(grow(boundsOf(controlPoints(sub)), 1), boxes)) { const part = clipTo(sub, box, user); if (part) fills.push(part) }
        changed = true
      }
    }
    if (stroke) {
      const close = sub.closed || closes(i), cut = hit[i] ? cutStroke(sub, close, boxes, user, dash) : undefined
      if (cut === undefined) {
        // A part cut before left its own place in the pattern set.
        const again = dash && shifted ? `[${dash.pattern.array.map(pdfNumber).join(' ')}] ${pdfNumber(dash.pattern.phase)} d ` : ''
        strokes.push(`${again}${original(sub, closes(i))}${dash ? ' S' : ''}`)
        shifted = false
      } else { if (cut) { strokes.push(cut); shifted = true } changed = true }
    }
    if (changed) count++
  })
  if (!count) return undefined
  const parts: string[] = []
  if (fill && fills.length) parts.push(`${fills.join('\n')} ${path.evenOdd ? 'f*' : 'f'}`)
  if (stroke && strokes.length) parts.push(dash ? `q ${strokes.join('\n')} Q` : `${strokes.join('\n')} S`)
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
