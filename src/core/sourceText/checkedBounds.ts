import { msg } from '../../i18n'
import type { PageRect } from '../rects'
import { fail } from './refusal'

/** What the app adds to a page's own limits (T38), in the page's source user space: the part of the page that is
 * shown (a crop in the app), and areas new text may neither enter nor come near, like an annotation (applied redactions). */
export interface PageBounds { frame?: PageRect; keepOut?: readonly PageRect[] }
const finiteRect = (r: unknown): r is PageRect => {
  const v = r as PageRect
  return !!v && typeof v === 'object' && [v.left, v.right, v.bottom, v.top].every(Number.isFinite) && v.left < v.right && v.bottom < v.top
}
/** Keep-out areas per page the worker accepts; 100 000 still analyse in well under a second. */
export const MAX_KEEP_OUT = 10_000
/** Bounds as the worker trusts them: plain finite rectangles, at most `MAX_KEEP_OUT` areas. */
export function checkedBounds(given: PageBounds | undefined): PageBounds {
  if (given === undefined) return {}
  const plain = (r: PageRect): PageRect => ({ left: r.left, right: r.right, bottom: r.bottom, top: r.top })
  if (typeof given !== 'object' || given === null || (given.frame !== undefined && !finiteRect(given.frame)) ||
    (given.keepOut !== undefined && (!Array.isArray(given.keepOut) || !given.keepOut.every(finiteRect))))
    fail(msg('sourceText.worker.badRequest'))
  if ((given.keepOut?.length ?? 0) > MAX_KEEP_OUT) fail(msg('sourceText.pdf.tooManyRedactions'))
  return { ...(given.frame ? { frame: plain(given.frame) } : {}), ...(given.keepOut?.length ? { keepOut: given.keepOut.map(plain) } : {}) }
}
