import { useEffect, useState } from 'react'
import type { EditorState } from '../core/model'
import { cachedInspection } from '../core/sourceText/client'
import { editAreas, pageLockSummary, paragraphBoxes } from '../core/sourceText/paragraphLocks'
import { sourceTextRefusal } from '../core/sourceText/revision'

/** What „Text ändern“ can do on a page: nothing at all (with the reason), or all but some locked paragraphs. */
export type PageTextLock =
  | { kind: 'page'; text: string }
  | { kind: 'paragraphs'; locked: number; total: number }
export type TextLocks = ReadonlyMap<string, PageTextLock>

const NONE: TextLocks = new Map()
/** Edits are often moved in many small steps: look again only once they rest. */
const SETTLE_MS = 300
/** Pages with edits analysed at most; further pages show their edits, not their locks. */
const MAX_PAGES = 60

/** Pages that „Text ändern“ cannot change at all, and pages where edits lock paragraphs.
 * Only pages with edits are analysed (in the worker, one after another, cached per page source);
 * a change of the document drops a running pass and starts a new one. `known`: the locks were worked out for this document
 * at least once (before that `locks` is empty for want of knowing, T28.4). */
export function useTextLocks(state: EditorState, original: ArrayBuffer | null, version: number): { locks: TextLocks; known: boolean } {
  const [result, setResult] = useState<{ original: ArrayBuffer | null; version: number; locks: TextLocks }>({ original: null, version: -1, locks: NONE })
  useEffect(() => {
    if (!original || !state.pages?.length) return
    const controller = new AbortController(), pages = state.pages, sources = state.pageSources ?? []
    const timer = window.setTimeout(async () => {
      const locks = new Map<string, PageTextLock>()
      let analysed = 0
      for (const page of pages) {
        if (controller.signal.aborted) return
        const refusal = sourceTextRefusal(state, page.id)
        if (refusal) { locks.set(page.id, { kind: 'page', text: refusal.text }); continue }
        const areas = editAreas(state, page.id)
        if (!areas.length || analysed >= MAX_PAGES) continue
        const bytes = page.sourceId === 'original' ? original : sources.find(source => source.id === page.sourceId)?.bytes
        if (!bytes) continue
        analysed++
        try {
          const boxes = paragraphBoxes(await cachedInspection(bytes, page.sourceIndex, controller.signal)).map(item => item.box)
          const summary = pageLockSummary(areas, boxes)
          if (summary.locked) locks.set(page.id, { kind: 'paragraphs', ...summary })
        } catch { /* An unreadable page simply has no marks; Text ändern says why when it is opened. */ }
      }
      if (!controller.signal.aborted) setResult({ original, version, locks })
    }, SETTLE_MS)
    return () => { controller.abort(); window.clearTimeout(timer) }
    // The editor version stands for every change of the state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [original, version])
  const known = !!original && result.original === original
  return { locks: known ? result.locks : NONE, known }
}

/** The sentence the „Text ändern“ button adds when nothing on the shown page can be changed; empty otherwise. */
export function textLockNote(lock: PageTextLock | undefined, pageNumber: number): string {
  if (!lock) return ''
  if (lock.kind === 'page') return lock.text.replace('Auf dieser Seite', `Auf Seite ${pageNumber}`)
  if (lock.locked < lock.total) return ''
  return lock.total === 1
    ? `Auf Seite ${pageNumber} liegt auf dem einzigen Absatz eine Ergänzung. Text ändern kann ihn nicht ändern; andere Seiten schon.`
    : `Auf Seite ${pageNumber} liegen auf allen Absätzen Ergänzungen. Text ändern kann dort nichts ändern; andere Seiten schon.`
}

/** What the page rail says about a page for „Text ändern“, for screen readers and the tooltip; empty when nothing is locked. */
export function textLockLabel(lock: PageTextLock | undefined): string {
  if (!lock) return ''
  if (lock.kind === 'page') return 'Text ändern: auf dieser Seite nicht möglich'
  const which = lock.locked >= lock.total ? 'alle Absätze' : lock.locked === 1 ? '1 Absatz' : `${lock.locked} Absätze`
  return `Text ändern: ${which} gesperrt, weil darauf etwas ergänzt ist`
}
