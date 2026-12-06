/** Page plan of the precise redaction (docs/t26-precise-redaction-and-fixes.md, Teil A). */

export const FALLBACK_REASONS = [
  'unknown-operator', 'content-too-large', 'type3-geometry',
  'inline-image', 'image-filter', 'pattern-or-shading', 'filled-path-crossing',
  'shared-object', 'annotation-appearance', 'verification-failed',
] as const
/** Why a page becomes an image instead of being redacted precisely. */
export type FallbackReason = typeof FALLBACK_REASONS[number]

export interface RemovedCounts { glyphs: number; images: number; paths: number; annotations: number }
export type PagePlan =
  | { kind: 'precise'; pageId: string; removed: RemovedCounts }
  | { kind: 'raster'; pageId: string; reason: FallbackReason }

/** Thrown while reading a page: the page falls back to the image with this reason. */
export class Fallback extends Error {
  readonly reason: FallbackReason
  constructor(reason: FallbackReason, detail: string) {
    super(detail)
    this.reason = reason
  }
}
export function fallback(reason: FallbackReason, detail: string): never { throw new Fallback(reason, detail) }
