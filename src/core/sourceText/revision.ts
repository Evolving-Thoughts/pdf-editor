import type { Command } from '../commands'
import type { EditorState } from '../model'
import { createId } from '../model'
import type { PageSource } from '../pages'

/** Replace one selected page's source revision. Other copies of that source page
 * remain unchanged. Keep geometry and all unrelated state; normal command order
 * handles subsequent overlays/page operations. No hidden change to original bytes. */
export function sourceRevision(state: EditorState, pageId: string, bytes: ArrayBuffer): Command {
  return sourceRevisions(state, [{ pageId, bytes }])
}
export type RefusalReason = 'form' | 'rotated' | 'cropped' | 'scaled' | 'redacted' | 'overlays' | 'missing'
/** Why this page's original text cannot be changed right now: one sentence and
 * why that is so. Null when it can. These are safety limits, not errors. */
export function sourceTextRefusal(state: EditorState, pageId: string): { reason: RefusalReason; text: string; why: string } | null {
  const page = state.pages?.find(value => value.id === pageId)
  const say = (reason: RefusalReason, because: string, why: string) => ({ reason, text: `Auf dieser Seite kannst du den Originaltext nicht ändern, weil ${because}.`, why })
  if (!page) return say('missing', 'sie nicht mehr da ist', 'Die Seite wurde entfernt oder ersetzt.')
  if (page.hasForms || page.hasXfa) return say('form', 'sie ein ausfüllbares Formular ist', 'Formularfelder und Text sind hier fest miteinander verbunden. Änderst du den Text, können Felder verrutschen oder ihren Inhalt verlieren.')
  if (page.rotation !== 0) return say('rotated', 'sie gedreht ist', 'Der Text wird nur auf ungedrehten Seiten neu gesetzt, damit jede Zeile genau dort bleibt, wo sie hingehört.')
  if (page.cropped) return say('cropped', 'sie zugeschnitten ist', 'Nach dem Zuschneiden lässt sich nicht mehr sicher prüfen, ob neuer Text noch auf die sichtbare Seite passt.')
  if (page.unit !== 1) return say('scaled', 'sie in ihrer Größe verändert wurde', 'Auf skalierten Seiten lässt sich die Lage jeder Zeile nicht sicher nachweisen.')
  if (page.redacted || state.redactions?.length) return say('redacted', 'eine Schwärzung vorgemerkt oder angewendet ist', 'Eine Schwärzung schreibt Seiten als Bild neu. Text darin lässt sich danach nicht mehr ändern, vorgemerkte Bereiche würden sich mit der Änderung überschneiden.')
  if (state.overlays.some(overlay => overlay.pageId === pageId)) return say('overlays', 'schon Ergänzungen auf der Seite liegen (Textfelder, Zeichnungen, Kommentare)', 'Ergänzungen liegen an festen Stellen über dem Text. Würde sich der Text darunter verschieben, passten sie nicht mehr dazu. Entferne sie auf der Folie, um den Originaltext zu ändern.')
  return null
}
/** The refusal as one sentence, or null. */
export const sourceTextBlocker = (state: EditorState, pageId: string): string | null => sourceTextRefusal(state, pageId)?.text ?? null

/** Several pages corrected together: one command, so one undo step. */
export function sourceRevisions(state: EditorState, revisions: readonly { pageId: string; bytes: ArrayBuffer }[]): Command {
  if (!revisions.length || new Set(revisions.map(r => r.pageId)).size !== revisions.length) throw new Error('Ungültige Originaltext-Korrektur.')
  for (const { pageId } of revisions) {
    const blocker = sourceTextBlocker(state, pageId)
    if (blocker) throw new Error(blocker)
  }
  const beforePages = state.pages!, beforeSources = state.pageSources ?? []
  const sources = new Map(revisions.map(r => [r.pageId, { id: createId(), bytes: r.bytes.slice(0) } as PageSource]))
  const afterPages = beforePages.map(value => sources.has(value.id) ? { ...value, sourceId: sources.get(value.id)!.id, revisionOf: value.revisionOf ?? value.sourceId } : value)
  const afterSources = [...beforeSources, ...sources.values()]
  return { label: 'Originaltext korrigieren', apply(target) { target.pages = afterPages; target.pageSources = afterSources }, revert(target) { target.pages = beforePages; target.pageSources = beforeSources } }
}
