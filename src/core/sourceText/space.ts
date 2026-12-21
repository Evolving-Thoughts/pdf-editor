/** Free-space rules for a re-laid paragraph, shared by the worker check and
 * the inline editor's fit display, so both judge a layout identically. */
import type { PageRect } from '../rects'
import { msg, type Msg } from '../../i18n'
import type { EditName } from './paragraphLocks'
export const union = (a: PageRect, b: PageRect): PageRect => ({
  left: Math.min(a.left, b.left),
  right: Math.max(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
  top: Math.max(a.top, b.top),
})
export const overlap = (a: PageRect, b: PageRect, gap = 0) =>
  a.left < b.right + gap && a.right + gap > b.left && a.bottom < b.top + gap && a.top + gap > b.bottom
export const contains = (a: PageRect, b: PageRect) =>
  a.left <= b.left + 0.001 && a.right + 0.001 >= b.right && a.bottom <= b.bottom + 0.001 && a.top + 0.001 >= b.top
export const separation = (a: PageRect, b: PageRect) =>
  Math.max(b.left - a.right, a.left - b.right, b.bottom - a.top, a.bottom - b.top, 0)

export interface BlockSpace {
  /** MediaBox and CropBox. */
  limits: PageRect[]
  /** Own clip, widened by the original overhang. */
  clip?: PageRect
  /** Union of the original line boxes. */
  whole?: PageRect
  leading: number
  /** Full-font band of the block's fonts relative to a baseline. */
  bandBottom: number
  bandTop: number
  /** Other content: text runs, images, graphics, annotations. */
  others: PageRect[]
  /** The edits on the page (paragraphLocks.ts), kept like other content and named when one is in the way. */
  edits?: readonly { box: PageRect; name: EditName }[]
}
/** Original line slot (full-font band from the unchanged origin). */
export const slotBox = (band: Pick<BlockSpace, 'bandBottom' | 'bandTop'>, left: number, baseline: number, right: number): PageRect => ({
  left, right: Math.max(left, right), bottom: baseline + band.bandBottom, top: baseline + band.bandTop,
})
/** Why `rect` (a changed original line slot with its `old` slot, or the ink of
 * a new line) is not allowed; undefined when it is. */
export function blockedBy(space: BlockSpace, rect: PageRect, old: PageRect | undefined, ink = rect): Msg | undefined {
  const { limits, clip } = space
  if (limits.some((l) => !contains(l, ink))) return msg('sourceText.space.pageEdge')
  if (clip && !contains(clip, ink)) return msg('sourceText.space.clip')
  for (const other of space.others) {
    const conflict = conflictWith(space, other, rect, old, ink)
    if (conflict) return msg(conflict === 'background' ? 'sourceText.space.background' : conflict === 'overlap' ? 'sourceText.space.overlap' : conflict === 'gap' ? 'sourceText.edit.gap' : 'sourceText.space.newLine')
  }
  // Edits follow the same rules as other content; the sentence names the one in the way.
  for (const { box, name } of space.edits ?? []) {
    const conflict = conflictWith(space, box, rect, old, ink)
    if (conflict) return conflict === 'newLine' ? msg('sourceText.space.newLineEdit', name) : conflict === 'overlap' ? msg('sourceText.space.overlapEdit', name) : conflict === 'gap' ? msg('sourceText.space.nearEdit', name) : msg('sourceText.space.background')
  }
  return undefined
}

type Conflict = 'background' | 'overlap' | 'gap' | 'newLine'
function conflictWith(space: BlockSpace, other: PageRect, rect: PageRect, old: PageRect | undefined, ink: PageRect): Conflict | undefined {
  const { whole } = space
  // Backgrounds contain the whole original block (page fills, boxes).
  if (whole && contains(other, whole)) {
    // Stay inside the background with its original margin (up to 3 pt).
    const margin = Math.max(0, Math.min(3, whole.left - other.left, other.right - whole.right, whole.bottom - other.bottom, other.top - whole.top))
    const inner = { left: other.left + margin, right: other.right - margin, bottom: other.bottom + margin, top: other.top - margin }
    return contains(inner, ink) ? undefined : 'background'
  }
  if (old && overlap(old, other)) {
    // Existing overlaps (e.g. the bounding box of an image beside a
    // contour-wrapped line) may not grow toward that content.
    return overlap(rect, other) && Math.min(rect.right, other.right) > Math.min(old.right, other.right) + 0.001 ? 'overlap' : undefined
  }
  const need = old ? Math.min(3, separation(old, other)) : Math.max(3, Math.min(whole ? separation(whole, other) : 3, space.leading / 2))
  if (overlap(rect, other, Math.max(0, need - 0.001))) return old ? 'gap' : 'newLine'
  return undefined
}
