import type { DocumentPage } from '../core/pages'
import type { PageTextLock } from './useTextLocks'
import { textLockLabel } from './useTextLocks'

/** The lock at a page (T26.12): one word under the thumbnail, the sentence in the tooltip and the description. */
export interface PageMark { word: 'geschwärzt' | 'gesperrt'; text: string }

const PRECISE = 'genau geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, Text und Bilder daneben bleiben erhalten.'
const RASTER = 'als Bild geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, die ganze Seite ist jetzt ein Bild.'

/**
 * Why a page carries a lock: it is redacted (how, as in the panel and the confirmation dialog), or „Text ändern“ must leave
 * paragraphs alone. With a page number the sentence is for the bar button, which stands far from the page.
 */
export function pageMark(page: DocumentPage, lock: PageTextLock | undefined, pageNumber?: number): PageMark | null {
  if (page.redacted) {
    const how = page.redaction?.as === 'precise' ? PRECISE : RASTER
    return {
      word: 'geschwärzt',
      text: pageNumber === undefined
        ? `Diese Seite ist ${how} Text ändern geht hier nicht mehr.`
        : `Seite ${pageNumber} ist ${how} Text ändern geht dort nicht mehr, auf anderen Seiten schon.`,
    }
  }
  return lock ? { word: 'gesperrt', text: textLockLabel(lock) } : null
}
