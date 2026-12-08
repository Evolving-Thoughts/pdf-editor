// Limits checked before expensive work. Values and measurements: docs/t20-large-pdfs.md.
import { MessageError, msg, type Msg } from '../../i18n'

export const MAX_PDF_BYTES = 512 * 1024 * 1024
export const MAX_PAGE_COUNT = 5000
export const MAX_TOTAL_SOURCE_BYTES = 1024 * 1024 * 1024

/** The reason is known and belongs in front of the user as it stands. `reason` names only the cause;
 * `message` adds that nothing changed where the check guards an open document. */
export class DocumentProblem extends MessageError {
  readonly reason: Msg
  constructor(reason: Msg, options: { message?: Msg; cause?: unknown } = {}) {
    super(options.message ?? reason)
    this.reason = reason
    if (options.cause !== undefined) this.cause = options.cause
  }
}

export function assertFileBudget(bytes: number): void {
  if (bytes > MAX_PDF_BYTES)
    throw new DocumentProblem(msg('pages.fileTooLarge', bytes, MAX_PDF_BYTES), { message: msg('pages.fileTooLarge', bytes, MAX_PDF_BYTES, true) })
}

export function assertPageBudget(pages: number): void {
  if (pages > MAX_PAGE_COUNT)
    throw new DocumentProblem(msg('pages.tooManyPages', pages, MAX_PAGE_COUNT), { message: msg('pages.tooManyPages', pages, MAX_PAGE_COUNT, true) })
}

export function assertSourceBudget(existing: number, added: number): void {
  if (existing + added > MAX_TOTAL_SOURCE_BYTES)
    throw new DocumentProblem(msg('pages.sourcesTooLarge', existing + added, MAX_TOTAL_SOURCE_BYTES),
      { message: msg('pages.sourcesTooLarge', existing + added, MAX_TOTAL_SOURCE_BYTES, true) })
}
