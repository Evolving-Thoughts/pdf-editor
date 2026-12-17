import type { Command } from '../commands'
import type { EditorState } from '../model'
import { createId } from '../model'
import type { PageSource } from '../pages'
import { editAreas, paragraphLock } from './paragraphLocks'
import type { PageRect } from '../rects'
import { MessageError, msg, type Msg } from '../../i18n'

/** Replace one selected page's source revision. Other copies of that source page
 * remain unchanged. Keep geometry and all unrelated state; normal command order
 * handles subsequent overlays/page operations. No hidden change to original bytes. */
export function sourceRevision(state: EditorState, pageId: string, bytes: ArrayBuffer, touched?: readonly PageRect[]): Command {
  return sourceRevisions(state, [{ pageId, bytes, touched }])
}
export type RefusalReason = 'form' | 'rotated' | 'cropped' | 'scaled' | 'redacted' | 'missing'
/** The refusal as one sentence; `pageNumber` names the page instead of „dieser Seite“. */
export const refusalText = (reason: RefusalReason, pageNumber?: number): Msg => pageNumber === undefined ? msg('sourceText.refusal', reason) : msg('sourceText.refusal', reason, pageNumber)
/** Why this page's original text cannot be changed at all right now: one sentence
 * and why that is so. Null when it can. These are safety limits, not errors.
 * Edits on the page lock only the paragraphs they lie on (`paragraphLocks.ts`). */
export function sourceTextRefusal(state: EditorState, pageId: string): { reason: RefusalReason; text: Msg; why: Msg } | null {
  const page = state.pages?.find(value => value.id === pageId)
  const say = (reason: RefusalReason, why: Msg) => ({ reason, text: refusalText(reason), why })
  if (!page) return say('missing', msg('sourceText.refusalWhy.missing'))
  // Ordinary form fields are obstacles in the worker and keep their values (T38). XFA lives outside the pages.
  if (page.hasXfa) return say('form', msg('sourceText.refusalWhy.form'))
  if (page.rotation !== 0) return say('rotated', msg('sourceText.refusalWhy.rotated'))
  if (page.cropped) return say('cropped', msg('sourceText.refusalWhy.cropped'))
  if (page.unit !== 1) return say('scaled', msg('sourceText.refusalWhy.scaled'))
  // A precise redaction leaves text; its areas are hard limits for the worker (`sourceBounds`). An image has no text.
  if (page.redacted && page.redaction?.as !== 'precise') return say('redacted', msg('sourceText.refusalWhy.redactedImage'))
  return null
}
/** The refusal as one sentence, or null. */
export const sourceTextBlocker = (state: EditorState, pageId: string): Msg | null => sourceTextRefusal(state, pageId)?.text ?? null

export interface SourceRevision {
  pageId: string
  bytes: ArrayBuffer
  /** Everything the change touched, before and after (source page space): needed when edits lie on the page. */
  touched?: readonly PageRect[]
}
/** Several pages corrected together: one command, so one undo step. */
export function sourceRevisions(state: EditorState, revisions: readonly SourceRevision[]): Command {
  if (!revisions.length || new Set(revisions.map(r => r.pageId)).size !== revisions.length) throw new MessageError(msg('sourceText.revisionInvalid'))
  for (const { pageId, touched } of revisions) {
    const blocker = sourceTextBlocker(state, pageId)
    if (blocker) throw new MessageError(blocker)
    const areas = editAreas(state, pageId)
    if (!areas.length) continue
    if (!touched) throw new MessageError(msg('sourceText.touchUnknown'))
    for (const box of touched) {
      const lock = paragraphLock(areas, box)
      if (lock) throw new MessageError(lock.text)
    }
  }
  const beforePages = state.pages!, beforeSources = state.pageSources ?? []
  const sources = new Map(revisions.map(r => [r.pageId, { id: createId(), bytes: r.bytes.slice(0) } as PageSource]))
  const afterPages = beforePages.map(value => sources.has(value.id) ? { ...value, sourceId: sources.get(value.id)!.id, revisionOf: value.revisionOf ?? value.sourceId } : value)
  const afterSources = [...beforeSources, ...sources.values()]
  return { label: msg('sourceText.undo'), apply(target) { target.pages = afterPages; target.pageSources = afterSources }, revert(target) { target.pages = beforePages; target.pageSources = beforeSources } }
}
