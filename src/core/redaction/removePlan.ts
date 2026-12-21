/** Page plan of the precise redaction (docs/t26-precise-redaction-and-fixes.md, Teil A). */
import { MessageError, msg, type Msg } from '../../i18n'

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
export class Fallback extends MessageError {
  readonly reason: FallbackReason
  constructor(reason: FallbackReason, detail: Msg) {
    super(detail)
    this.reason = reason
  }
}
export function fallback(reason: FallbackReason, detail: Msg): never { throw new Fallback(reason, detail) }

/**
 * One everyday sentence per reason, as the confirmation says it after „Seite 4 wird
 * zum Bild:“ (`one`) or „Seiten 2 und 4 werden zum Bild:“ (`many`).
 */
export const FALLBACK_SENTENCES: Record<FallbackReason, { one: Msg; many: Msg }> = {
  'unknown-operator': { one: msg('redaction.fallback.unknownOperator.one'), many: msg('redaction.fallback.unknownOperator.many') },
  'content-too-large': { one: msg('redaction.fallback.contentTooLarge.one'), many: msg('redaction.fallback.contentTooLarge.many') },
  'type3-geometry': { one: msg('redaction.fallback.type3Geometry.one'), many: msg('redaction.fallback.type3Geometry.many') },
  'inline-image': { one: msg('redaction.fallback.inlineImage.one'), many: msg('redaction.fallback.inlineImage.many') },
  'image-filter': { one: msg('redaction.fallback.imageFilter.one'), many: msg('redaction.fallback.imageFilter.many') },
  'pattern-or-shading': { one: msg('redaction.fallback.patternOrShading.one'), many: msg('redaction.fallback.patternOrShading.many') },
  'filled-path-crossing': { one: msg('redaction.fallback.filledPathCrossing.one'), many: msg('redaction.fallback.filledPathCrossing.many') },
  'shared-object': { one: msg('redaction.fallback.sharedObject.one'), many: msg('redaction.fallback.sharedObject.many') },
  'annotation-appearance': { one: msg('redaction.fallback.annotationAppearance.one'), many: msg('redaction.fallback.annotationAppearance.many') },
  'verification-failed': { one: msg('redaction.fallback.verificationFailed.one'), many: msg('redaction.fallback.verificationFailed.many') },
}
