// A file of the app that did not load (a code chunk, a worker script): offline after an update, or the server lost it. Opening,
// export and redaction say it with the same sentence, so the person knows to reload rather than to doubt their PDF (Claude review 3).
import { MessageError, msg } from '../../i18n'

export const APP_PART_MISSING = msg('pages.appPartMissing')

/** How browsers word a module or chunk that could not be fetched (Chromium, Firefox, Safari, Vite's preload). */
const MODULE_FAILED = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading chunk [\w-]+ failed/i

export function missingAppPart(problem: unknown): boolean {
  if (problem instanceof MessageError) return problem.msg.key === APP_PART_MISSING.key
  return problem instanceof Error && (problem.name === 'ChunkLoadError' || MODULE_FAILED.test(problem.message))
}

/** A worker whose script never ran reports a plain `error` Event; a crash while it runs is an ErrorEvent. */
export const workerNeverLoaded = (event: unknown): boolean =>
  typeof Event !== 'undefined' && event instanceof Event && !(typeof ErrorEvent !== 'undefined' && event instanceof ErrorEvent)
