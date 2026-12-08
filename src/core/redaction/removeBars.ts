/**
 * The bars over precise pages (T26.4). Overlapping areas of one fill are drawn as
 * the outline of their union: a bar drawn as its own rectangle would put its edge
 * inside the neighbouring area, which is a path under that area. Areas of different
 * fills that overlap cannot be drawn without that (the caller refuses them).
 */
import type { Box } from './removeGeometry'
import { pdfNumber } from './removeGeometry'

type Vertex = readonly [number, number]

/** Closed loops (counter-clockwise, holes clockwise) around the union of the boxes, axis-parallel, without collinear vertices. */
export function barOutlines(boxes: readonly Box[]): Vertex[][] {
  const real = boxes.filter(b => b.x1 > b.x0 && b.y1 > b.y0)
  const xs = [...new Set(real.flatMap(b => [b.x0, b.x1]))].sort((a, b) => a - b)
  const ys = [...new Set(real.flatMap(b => [b.y0, b.y1]))].sort((a, b) => a - b)
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < xs.length - 1 && j < ys.length - 1 &&
    real.some(b => b.x0 <= xs[i] && b.x1 >= xs[i + 1] && b.y0 <= ys[j] && b.y1 >= ys[j + 1])
  const key = (i: number, j: number) => `${i},${j}`
  const edges = new Map<string, [number, number][]>()
  const add = (from: [number, number], to: [number, number]) => { const k = key(...from); edges.set(k, [...(edges.get(k) ?? []), to]) }
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (!inside(i, j)) continue
    if (!inside(i, j - 1)) add([i, j], [i + 1, j])
    if (!inside(i + 1, j)) add([i + 1, j], [i + 1, j + 1])
    if (!inside(i, j + 1)) add([i + 1, j + 1], [i, j + 1])
    if (!inside(i - 1, j)) add([i, j + 1], [i, j])
  }
  const loops: Vertex[][] = []
  const starts = () => [...edges.entries()].filter(([, to]) => to.length).map(([k]) => k.split(',').map(Number) as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0])
  for (let next = starts()[0]; next; next = starts()[0]) {
    const points: [number, number][] = []
    let at = next
    do {
      points.push(at)
      const out = edges.get(key(...at))!
      at = out.shift()!
    } while (at[0] !== next[0] || at[1] !== next[1])
    // Drop vertices that lie on a straight run.
    const kept = points.filter((p, n) => {
      const prev = points[(n + points.length - 1) % points.length], after = points[(n + 1) % points.length]
      return !((prev[0] === p[0] && p[0] === after[0]) || (prev[1] === p[1] && p[1] === after[1]))
    })
    loops.push(kept.map(([i, j]) => [xs[i], ys[j]] as const))
  }
  return loops
}

/** Content that paints the bars of one page: one filled path per fill, from the union outlines. */
export function barContent(areas: readonly { box: Box; fill: 'black' | 'white' }[]): string {
  const out: string[] = []
  for (const fill of ['black', 'white'] as const) {
    const loops = barOutlines(areas.filter(a => a.fill === fill).map(a => a.box))
    if (!loops.length) continue
    const path = loops.map(loop => loop.map(([x, y], n) => `${pdfNumber(x)} ${pdfNumber(y)} ${n ? 'l' : 'm'}`).join(' ') + ' h').join(' ')
    out.push(`q ${fill === 'white' ? '1' : '0'} g ${path} f Q`)
  }
  return out.join('\n')
}

/** Whether a black and a white area overlap: their bars cannot both stay off the other's area. */
export function mixedOverlap(areas: readonly { box: Box; fill: 'black' | 'white' }[]): boolean {
  return areas.some((a, n) => areas.some((b, m) => m > n && a.fill !== b.fill &&
    a.box.x0 < b.box.x1 && b.box.x0 < a.box.x1 && a.box.y0 < b.box.y1 && b.box.y0 < a.box.y1))
}
