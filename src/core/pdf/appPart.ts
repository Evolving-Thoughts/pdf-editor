// Parts of the app that opening a PDF loads on demand (Claude r3 3), framework-free (ADR-004).
import { msg } from '../../i18n'
import { DocumentProblem } from './documentBudget'

/** How long such a part may take to arrive: the PDF.js worker, a part loaded on demand. It comes from the app's own cache or
 *  address; a first visit on a weak connection may need a while, a stalled request ends here. Reading the file has no limit. */
export const APP_PART_WAIT_MS = 60_000

/** Said as a missing part of the app (reload), not as a problem of the file. */
export const appPartMissing = (cause?: unknown) => new DocumentProblem(msg('pages.appPartMissing'), cause === undefined ? {} : { cause })

/** A part that fails to load or does not arrive in time is a missing part of the app. */
export function appPart<T>(load: () => Promise<T>, ms = APP_PART_WAIT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(appPartMissing()), ms)
    load().then(part => { clearTimeout(timer); resolve(part) }, problem => { clearTimeout(timer); reject(appPartMissing(problem)) })
  })
}
