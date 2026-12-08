import type { Command } from '../commands'
import type { EditorState } from '../model'
import { createId } from '../model'
import type { PageSource } from '../pages'
import { editAreas, paragraphLock } from './paragraphLocks'
import type { PageRect } from '../rects'

/** Replace one selected page's source revision. Other copies of that source page
 * remain unchanged. Keep geometry and all unrelated state; normal command order
 * handles subsequent overlays/page operations. No hidden change to original bytes. */
export function sourceRevision(state: EditorState, pageId: string, bytes: ArrayBuffer, touched?: readonly PageRect[]): Command {
  return sourceRevisions(state, [{ pageId, bytes, touched }])
}
export type RefusalReason = 'form' | 'rotated' | 'cropped' | 'scaled' | 'redacted' | 'missing'
/** Why this page's original text cannot be changed at all right now: one sentence
 * and why that is so. Null when it can. These are safety limits, not errors.
 * Edits on the page lock only the paragraphs they lie on (`paragraphLocks.ts`). */
export function sourceTextRefusal(state: EditorState, pageId: string): { reason: RefusalReason; text: string; why: string } | null {
  const page = state.pages?.find(value => value.id === pageId)
  const say = (reason: RefusalReason, because: string, why: string) => ({ reason, text: `Auf dieser Seite kannst du den Originaltext nicht ändern, weil ${because}.`, why })
  if (!page) return say('missing', 'sie nicht mehr da ist', 'Die Seite wurde entfernt oder ersetzt.')
  if (page.hasForms || page.hasXfa) return say('form', 'sie ein ausfüllbares Formular ist', 'Formularfelder und Text sind hier fest miteinander verbunden. Änderst du den Text, können Felder verrutschen oder ihren Inhalt verlieren.')
  if (page.rotation !== 0) return say('rotated', 'sie gedreht ist', 'Der Text wird nur auf ungedrehten Seiten neu gesetzt, damit jede Zeile genau dort bleibt, wo sie hingehört.')
  if (page.cropped) return say('cropped', 'sie zugeschnitten ist', 'Nach dem Zuschneiden lässt sich nicht mehr sicher prüfen, ob neuer Text noch auf die sichtbare Seite passt.')
  if (page.unit !== 1) return say('scaled', 'sie in ihrer Größe verändert wurde', 'Auf skalierten Seiten lässt sich die Lage jeder Zeile nicht sicher nachweisen.')
  if (page.redacted) return say('redacted', 'sie geschwärzt wurde', page.redaction?.as === 'precise'
    ? 'Die Schwärzung steht fest in der Seite: Was unter den Balken stand, ist entfernt. Den übrigen Text kann Text ändern danach nicht mehr neu setzen.'
    : 'Die Schwärzung hat die Seite als Bild neu geschrieben. Text darin lässt sich danach nicht mehr ändern.')
  return null
}
/** The refusal as one sentence, or null. */
export const sourceTextBlocker = (state: EditorState, pageId: string): string | null => sourceTextRefusal(state, pageId)?.text ?? null

export interface SourceRevision {
  pageId: string
  bytes: ArrayBuffer
  /** Everything the change touched, before and after (source page space): needed when edits lie on the page. */
  touched?: readonly PageRect[]
}
/** Several pages corrected together: one command, so one undo step. */
export function sourceRevisions(state: EditorState, revisions: readonly SourceRevision[]): Command {
  if (!revisions.length || new Set(revisions.map(r => r.pageId)).size !== revisions.length) throw new Error('Ungültige Originaltext-Korrektur.')
  for (const { pageId, touched } of revisions) {
    const blocker = sourceTextBlocker(state, pageId)
    if (blocker) throw new Error(blocker)
    const areas = editAreas(state, pageId)
    if (!areas.length) continue
    if (!touched) throw new Error('Auf dieser Seite liegen Ergänzungen, und es ist nicht bekannt, welche Stelle die Änderung berührt.')
    for (const box of touched) {
      const lock = paragraphLock(areas, box)
      if (lock) throw new Error(lock.text)
    }
  }
  const beforePages = state.pages!, beforeSources = state.pageSources ?? []
  const sources = new Map(revisions.map(r => [r.pageId, { id: createId(), bytes: r.bytes.slice(0) } as PageSource]))
  const afterPages = beforePages.map(value => sources.has(value.id) ? { ...value, sourceId: sources.get(value.id)!.id, revisionOf: value.revisionOf ?? value.sourceId } : value)
  const afterSources = [...beforeSources, ...sources.values()]
  return { label: 'Originaltext korrigieren', apply(target) { target.pages = afterPages; target.pageSources = afterSources }, revert(target) { target.pages = beforePages; target.pageSources = beforeSources } }
}
