import type { DocumentPage } from '../core/pages'
import type { PageTextLock } from './useTextLocks'
import { textLockLabel } from './useTextLocks'

/** Where the rail is seen: while editing, or in „Text ändern“, the only place where locked paragraphs matter (T27.6). */
export type PageMarkMode = 'edit' | 'sourceText'

/** The lock at a page (T26.12): a word under the thumbnail, the sentence in the tooltip and the description.
 *  `word: null` is a sign without a word: paragraphs locked for „Text ändern“, seen while editing (T27.6). */
export interface PageMark { word: 'geschwärzt' | 'gesperrt' | null; text: string }

const PRECISE = 'genau geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, Text und Bilder daneben bleiben erhalten.'
const RASTER = 'als Bild geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, die ganze Seite ist jetzt ein Bild.'

/**
 * Why a page carries a lock: it is redacted (how, as in the panel and the confirmation dialog; said everywhere), or „Text
 * ändern“ must leave paragraphs alone (said only there; while editing a wordless sign, and nothing for a page it cannot touch at
 * all, which a form PDF would show on every page). With a page number the sentence is for the bar button, far from the page.
 */
export function pageMark(page: DocumentPage, lock: PageTextLock | undefined, mode: PageMarkMode, pageNumber?: number): PageMark | null {
  if (page.redacted) {
    const how = page.redaction?.as === 'precise' ? PRECISE : RASTER
    return {
      word: 'geschwärzt',
      text: pageNumber === undefined
        ? `Diese Seite ist ${how} Text ändern geht hier nicht mehr.`
        : `Seite ${pageNumber} ist ${how} Text ändern geht dort nicht mehr, auf anderen Seiten schon.`,
    }
  }
  if (!lock) return null
  if (mode === 'sourceText') return { word: 'gesperrt', text: textLockLabel(lock) }
  return lock.kind === 'paragraphs' ? { word: null, text: textLockLabel(lock) } : null
}
