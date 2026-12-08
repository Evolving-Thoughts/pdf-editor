import type { SourcePageGeometry } from '../core/pdf/loadPdf'
import type { Box } from '../core/sourceText/space'

/** Most frequent colour inside page rectangles of the rendered canvas. */
export function pageBackground(canvas: HTMLCanvasElement | null, rects: readonly Box[], size: SourcePageGeometry) {
  const ctx = canvas?.getContext('2d', { willReadFrequently: true })
  if (!canvas || !ctx || !canvas.width) return '#fff'
  const t = size.sourceTransform, sx = canvas.width / size.width, sy = canvas.height / size.height
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor((r.left + t[4]) * sx)), x1 = Math.min(canvas.width, Math.ceil((r.right + t[4]) * sx))
    const y0 = Math.max(0, Math.floor((t[5] - r.top) * sy)), y1 = Math.min(canvas.height, Math.ceil((t[5] - r.bottom) * sy))
    if (x1 <= x0 || y1 <= y0) continue
    const data = readPixels(ctx, x0, y0, x1 - x0, y1 - y0)
    if (!data) return '#fff'
    const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 4000)))
    for (let y = 0; y < y1 - y0; y += step)
      for (let x = 0; x < x1 - x0; x += step) {
        const i = (y * (x1 - x0) + x) * 4, key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)
        const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
        c.n++; c.r += data[i]; c.g += data[i + 1]; c.b += data[i + 2]
        counts.set(key, c)
      }
  }
  let best: { n: number; r: number; g: number; b: number } | undefined
  for (const c of counts.values()) if (!best || c.n > best.n) best = c
  return best ? `rgb(${Math.round(best.r / best.n)},${Math.round(best.g / best.n)},${Math.round(best.b / best.n)})` : '#fff'
}

/** An unreadable canvas (tainted, or refused by the browser) gives no colour; the caller then paints white. */
function readPixels(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  try {
    return ctx.getImageData(x, y, width, height).data
  } catch {
    return undefined
  }
}
