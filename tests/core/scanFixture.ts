// Synthetic photos of a sheet with known corners (T39.10): the sheet carries a black frame at 10 % from its edges and lines of
// "text", seen in perspective on a textured table. What the analysis finds can be checked against the corners and the frame.
import { homography, project, type Point, type Quad } from '../../src/core/scan/geometry'
import type { Rgba } from '../../src/core/scan/raster'

export const FRAME_INSET = 0.1
const FRAME_WIDTH = 0.01

/** The sheet's grey at paper point (u, v), both 0..1. */
export function paper(u: number, v: number): number {
  const frame = (Math.abs(u - FRAME_INSET) < FRAME_WIDTH / 2 || Math.abs(u - (1 - FRAME_INSET)) < FRAME_WIDTH / 2) && v > FRAME_INSET - FRAME_WIDTH / 2 && v < 1 - FRAME_INSET + FRAME_WIDTH / 2
    || (Math.abs(v - FRAME_INSET) < FRAME_WIDTH / 2 || Math.abs(v - (1 - FRAME_INSET)) < FRAME_WIDTH / 2) && u > FRAME_INSET - FRAME_WIDTH / 2 && u < 1 - FRAME_INSET + FRAME_WIDTH / 2
  if (frame) return 20
  const line = v > 0.2 && v < 0.8 && u > 0.18 && u < 0.82 && Math.abs(((v - 0.2) % 0.04) - 0.02) < 0.004
  return line ? 60 : 236
}

/** A seeded noise so every run sees the same picture. */
function noise(seed: number) {
  let state = seed >>> 0
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32 }
}

export interface PhotoOptions { background?: number; lightFall?: number; seed?: number }

/** A `width`×`height` photo with the sheet's corners at `corners` (top left, top right, bottom right, bottom left). */
export function photo(width: number, height: number, corners: Quad, { background = 95, lightFall = 25, seed = 7 }: PhotoOptions = {}): Rgba {
  const toPaper = homography(corners, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])
  const random = noise(seed), data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const { x: u, y: v } = project(toPaper, { x: x + 0.5, y: y + 0.5 })
      // Light falls off towards the bottom right, like a lamp at the top left.
      const shade = 1 - lightFall / 255 * (x / width + y / height) / 2
      const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1
      const grey = inside ? paper(u, v) * shade + (random() - 0.5) * 10
        : (background + 18 * Math.sin(x / 13) * Math.sin(y / 29)) * shade + (random() - 0.5) * 24
      const i = (y * width + x) * 4
      data[i] = grey + 6; data[i + 1] = grey; data[i + 2] = grey - 6; data[i + 3] = 255
    }
  return { width, height, data }
}

/** A flat scan: the sheet fills the picture, its writing turned by `degrees` clockwise about the centre. */
export function turnedScan(width: number, height: number, degrees: number): Rgba {
  const a = degrees * Math.PI / 180, sin = Math.sin(a), cos = Math.cos(a), cx = width / 2, cy = height / 2
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      // Back to the straight sheet: turn the other way.
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy
      const u = (cx + dx * cos + dy * sin) / width, v = (cy - dx * sin + dy * cos) / height
      const grey = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? paper(u, v) : 255
      const i = (y * width + x) * 4
      data[i] = data[i + 1] = data[i + 2] = grey; data[i + 3] = 255
    }
  return { width, height, data }
}

export const greyAt = (image: Rgba, x: number, y: number) => image.data[(Math.round(y) * image.width + Math.round(x)) * 4 + 1]

export const cornerError = (found: Quad, expected: Quad) => Math.max(...found.map((p: Point, i) => Math.hypot(p.x - expected[i].x, p.y - expected[i].y)))
