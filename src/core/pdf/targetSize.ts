// Core module: compress to a target size (T39.6). It tries image levels from the mildest to the readability floor and keeps the
// mildest that fits. It never goes below the floor: a target that needs more is answered honestly with the smallest size reached.
import { checkExportAbort, compressPdf, type CompressionLevel, type ImageEncoder } from './compressPdf'

/** From the mildest to the strongest. The last one is the readability floor: a full A4 scan keeps about 100 dpi, small print stays
 *  legible. Below it the app does not go on its own (PRODUCT.md, Prinzip 2). */
export const TARGET_LEVELS: readonly CompressionLevel[] = [
  { maxEdge: 2400, jpegQuality: 0.9 },
  { maxEdge: 2000, jpegQuality: 0.82 },
  { maxEdge: 1800, jpegQuality: 0.75 },
  { maxEdge: 1500, jpegQuality: 0.7 },
  { maxEdge: 1200, jpegQuality: 0.6 },
]
export const READABLE_FLOOR = TARGET_LEVELS[TARGET_LEVELS.length - 1]

/** Suggested targets in MB (1 MB = 1 000 000 bytes, as portals state their limits). */
export const TARGET_SUGGESTIONS_MB = [1, 2, 5, 10] as const
export const MB = 1_000_000
/** Smaller targets are typos or impossible for any PDF with content; larger ones need no compression in practice. */
export const TARGET_RANGE_MB = { min: 0.1, max: 1000 } as const

/** A typed value in MB („2,5“ or „2.5“) as bytes, or null when it is no usable target. */
export function parseTargetMb(input: string): number | null {
  const text = input.trim().replace(',', '.')
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null
  const value = Number(text)
  if (!(value >= TARGET_RANGE_MB.min && value <= TARGET_RANGE_MB.max)) return null
  return Math.round(value * MB)
}

export type TargetOutcome =
  /** The file was already small enough; nothing was changed. */
  | { kind: 'already'; bytes: Uint8Array; target: number }
  /** The mildest level that fits. `step`: its place in TARGET_LEVELS. */
  | { kind: 'fits'; bytes: Uint8Array; target: number; level: CompressionLevel; step: number; optimizedImages: number }
  /** Even the readability floor is too big. `bytes`: the smallest file reached (it may be the unchanged one).
   *  `reason`: `images` – images were reduced down to the floor; `content` – nothing the app may shrink (text, fonts, unsupported images). */
  | { kind: 'unreachable'; bytes: Uint8Array; target: number; level: CompressionLevel; reason: 'images' | 'content'; optimizedImages: number }

export interface TargetProgress { attempt: number; done: number; total: number }

/** Tries the floor first: if even that is too big, there is nothing to search. Otherwise a binary search over the ladder finds the
 *  mildest level that fits, in at most 1 + log2(levels) passes. Cancelling stops between and inside passes. */
export async function compressToTarget(
  bytes: Uint8Array,
  target: number,
  encode: ImageEncoder,
  options: { signal?: AbortSignal; onProgress?: (progress: TargetProgress) => void; levels?: readonly CompressionLevel[] } = {},
): Promise<TargetOutcome> {
  const { signal, onProgress, levels = TARGET_LEVELS } = options
  checkExportAbort(signal)
  if (!(target > 0)) throw new Error('Ungültige Zielgröße.')
  if (bytes.length <= target) return { kind: 'already', bytes, target }
  let attempt = 0
  const run = async (step: number) => {
    const current = ++attempt
    const result = await compressPdf(bytes, levels[step], encode, { signal, onProgress: (done, total) => onProgress?.({ attempt: current, done, total }) })
    checkExportAbort(signal)
    return result
  }
  const floorStep = levels.length - 1
  const floor = await run(floorStep)
  if (floor.bytes.length > target)
    return { kind: 'unreachable', bytes: floor.bytes, target, level: levels[floorStep], reason: floor.optimizedImages ? 'images' : 'content', optimizedImages: floor.optimizedImages }
  let best = { step: floorStep, result: floor }
  let low = 0, high = floorStep
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const result = await run(middle)
    if (result.bytes.length <= target) { best = { step: middle, result }; high = middle }
    else low = middle + 1
  }
  return { kind: 'fits', bytes: best.result.bytes, target, level: levels[best.step], step: best.step, optimizedImages: best.result.optimizedImages }
}
