// A file of the app that did not load or did not arrive (a code chunk, a worker script): offline after an update, a stalled
// first visit, or the server lost it. Opening, export and redaction say it with the same sentence, so the person knows to
// reload rather than to doubt their PDF (Claude review 3). Framework-free (ADR-004).
import { MessageError, msg } from '../../i18n'
import { DocumentProblem } from './documentBudget'

export const APP_PART_MISSING = msg('pages.appPartMissing')

/** How long such a part may take to arrive: the PDF.js worker, a part loaded on demand. It comes from the app's own cache or
 *  address; a first visit on a weak connection may need a while, a stalled request ends here. Reading the file has no limit. */
export const APP_PART_WAIT_MS = 60_000

/** Said as a missing part of the app (reload), not as a problem of the file. */
export const appPartMissing = (cause?: unknown) => new DocumentProblem(APP_PART_MISSING, cause === undefined ? {} : { cause })

/** A part that fails to load or does not arrive in time is a missing part of the app. */
export function appPart<T>(load: () => Promise<T>, ms = APP_PART_WAIT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(appPartMissing()), ms)
    load().then(part => { clearTimeout(timer); resolve(part) }, problem => { clearTimeout(timer); reject(appPartMissing(problem)) })
  })
}

/** How browsers word a module or chunk that could not be fetched (Chromium, Firefox, Safari, Vite's preload). */
const MODULE_FAILED = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk [\w-]+ failed/i

export function missingAppPart(problem: unknown): boolean {
  if (problem instanceof MessageError) return problem.msg.key === APP_PART_MISSING.key
  return problem instanceof Error && (problem.name === 'ChunkLoadError' || MODULE_FAILED.test(problem.message))
}

/** A worker whose script never ran reports a plain `error` Event; a crash while it runs is an ErrorEvent. */
export const workerNeverLoaded = (event: unknown): boolean =>
  typeof Event !== 'undefined' && event instanceof Event && !(typeof ErrorEvent !== 'undefined' && event instanceof ErrorEvent)
