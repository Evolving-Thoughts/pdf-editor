// Pixel work for scanning (T39.10), on plain arrays so it runs in a worker and in Vitest alike (ADR-004).
// Small and general on purpose: grey values, blur, a threshold, connected regions and a perspective warp are what the line and
// box search of T39.4 needs too.
import { homography, project, type Quad } from './geometry'

/** An RGBA picture as the canvas hands it out (ImageData has the same shape). */
export interface Rgba { width: number; height: number; data: Uint8ClampedArray }
/** One grey value per pixel, 0 black to 255 white. */
export interface Gray { width: number; height: number; data: Uint8Array }

export function grayOf(image: Rgba): Gray {
  const { width, height, data } = image, out = new Uint8Array(width * height)
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8
  return { width, height, data: out }
}

/** Shrinks by averaging whole blocks so the longer side is at most `maxSide`; returns the factor from small to original. */
export function shrink(gray: Gray, maxSide: number): { gray: Gray; factor: number } {
  const step = Math.max(1, Math.ceil(Math.max(gray.width, gray.height) / maxSide))
  if (step === 1) return { gray, factor: 1 }
  const width = Math.floor(gray.width / step), height = Math.floor(gray.height / step), out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let dy = 0; dy < step; dy++) {
        const row = (y * step + dy) * gray.width + x * step
        for (let dx = 0; dx < step; dx++) sum += gray.data[row + dx]
      }
      out[y * width + x] = sum / (step * step)
    }
  return { gray: { width, height, data: out }, factor: step }
}

/** Box blur with the given radius, horizontally then vertically. */
export function blur(gray: Gray, radius: number): Gray {
  if (radius < 1) return gray
  const { width, height } = gray, temp = new Uint8Array(width * height), out = new Uint8Array(width * height)
  const pass = (src: Uint8Array, dst: Uint8Array, length: number, count: number, stride: number, along: number) => {
    for (let line = 0; line < count; line++) {
      const base = line * stride
      for (let i = 0; i < length; i++) {
        let sum = 0, n = 0
        for (let k = Math.max(0, i - radius); k <= Math.min(length - 1, i + radius); k++) { sum += src[base + k * along]; n++ }
        dst[base + i * along] = sum / n
      }
    }
  }
  pass(gray.data, temp, width, height, width, 1)
  pass(temp, out, height, width, 1, width)
  return { width, height, data: out }
}

/** Otsu's threshold: the grey value that best splits the picture into a dark and a light part. */
export function otsu(gray: Gray): number {
  const histogram = new Float64Array(256)
  for (const value of gray.data) histogram[value]++
  const total = gray.data.length
  let sumAll = 0
  for (let i = 0; i < 256; i++) sumAll += i * histogram[i]
  let sumDark = 0, weightDark = 0, best = 0, threshold = 127
  for (let t = 0; t < 256; t++) {
    weightDark += histogram[t]
    if (!weightDark) continue
    const weightLight = total - weightDark
    if (!weightLight) break
    sumDark += t * histogram[t]
    const meanDark = sumDark / weightDark, meanLight = (sumAll - sumDark) / weightLight
    const between = weightDark * weightLight * (meanDark - meanLight) ** 2
    if (between > best) { best = between; threshold = t }
  }
  return threshold
}

/** The largest 4-connected region of set pixels: a mask of it and its size. */
export function largestRegion(mask: Uint8Array, width: number, height: number): { region: Uint8Array; size: number } {
  const label = new Int32Array(width * height), queue = new Int32Array(width * height)
  let next = 0, bestLabel = 0, bestSize = 0
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue
    next++
    let head = 0, tail = 0, size = 0
    queue[tail++] = start
    label[start] = next
    while (head < tail) {
      const i = queue[head++], x = i % width
      size++
      const visit = (j: number) => { if (mask[j] && !label[j]) { label[j] = next; queue[tail++] = j } }
      if (x > 0) visit(i - 1)
      if (x < width - 1) visit(i + 1)
      if (i >= width) visit(i - width)
      if (i < mask.length - width) visit(i + width)
    }
    if (size > bestSize) { bestSize = size; bestLabel = next }
  }
  const region = new Uint8Array(width * height)
  if (bestLabel) for (let i = 0; i < region.length; i++) region[i] = label[i] === bestLabel ? 1 : 0
  return { region, size: bestSize }
}

/** Fills holes: every unset pixel that cannot reach the border through unset pixels becomes set (writing on the sheet). */
export function fillHoles(region: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(width * height), queue = new Int32Array(width * height)
  let tail = 0
  const seed = (i: number) => { if (!region[i] && !outside[i]) { outside[i] = 1; queue[tail++] = i } }
  for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x) }
  for (let y = 0; y < height; y++) { seed(y * width); seed(y * width + width - 1) }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % width
    if (x > 0) seed(i - 1)
    if (x < width - 1) seed(i + 1)
    if (i >= width) seed(i - width)
    if (i < region.length - width) seed(i + width)
  }
  const filled = new Uint8Array(width * height)
  for (let i = 0; i < filled.length; i++) filled[i] = outside[i] ? 0 : 1
  return filled
}

/**
 * The quad of `source` drawn straight into a `width`×`height` picture (bilinear). Outside the source stays white, like paper.
 * Corners map in order: top left, top right, bottom right, bottom left.
 */
export function warp(source: Rgba, quad: Quad, width: number, height: number): Rgba {
  const h = homography([{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }], quad)
  const out = new Uint8ClampedArray(width * height * 4), src = source.data, sw = source.width, sh = source.height
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = project(h, { x: x + 0.5, y: y + 0.5 }), o = (y * width + x) * 4
      const fx = p.x - 0.5, fy = p.y - 0.5
      if (!(fx >= -0.5 && fy >= -0.5 && fx <= sw - 0.5 && fy <= sh - 0.5)) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 255; continue }
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)))
      const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1)
      const ax = Math.max(0, Math.min(1, fx - x0)), ay = Math.max(0, Math.min(1, fy - y0))
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4
      for (let c = 0; c < 3; c++) {
        const top = src[i00 + c] * (1 - ax) + src[i10 + c] * ax, bottom = src[i01 + c] * (1 - ax) + src[i11 + c] * ax
        out[o + c] = top * (1 - ay) + bottom * ay
      }
      out[o + 3] = 255
    }
  }
  return { width, height, data: out }
}
