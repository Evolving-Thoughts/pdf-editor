// Limits checked before expensive work. Values and measurements: docs/t20-large-pdfs.md.
export const MAX_PDF_BYTES = 512 * 1024 * 1024
export const MAX_PAGE_COUNT = 5000
export const MAX_TOTAL_SOURCE_BYTES = 1024 * 1024 * 1024

const mebibytes = (bytes: number) => `${new Intl.NumberFormat('de-DE').format(Math.round(bytes / 1024 / 1024))} MiB`
const count = (value: number) => new Intl.NumberFormat('de-DE').format(value)

const KEPT = 'Der bisherige Stand bleibt unverändert.'

/** The reason is known and belongs in front of the user as it stands. `reason` names only the cause;
 * the message adds that nothing changed where the check guards an open document. */
export class DocumentProblem extends Error {
  readonly reason: string
  constructor(reason: string, options: { keepsCurrent?: boolean; cause?: unknown } = {}) {
    super(options.keepsCurrent ? `${reason} ${KEPT}` : reason, { cause: options.cause })
    this.reason = reason
  }
}

export function assertFileBudget(bytes: number): void {
  if (bytes > MAX_PDF_BYTES)
    throw new DocumentProblem(`Die Datei ist mit ${mebibytes(bytes)} zu groß. Möglich sind bis zu ${mebibytes(MAX_PDF_BYTES)}.`, { keepsCurrent: true })
}

export function assertPageBudget(pages: number): void {
  if (pages > MAX_PAGE_COUNT)
    throw new DocumentProblem(`Das Dokument hätte ${count(pages)} Seiten. Möglich sind bis zu ${count(MAX_PAGE_COUNT)} Seiten.`, { keepsCurrent: true })
}

export function assertSourceBudget(existing: number, added: number): void {
  if (existing + added > MAX_TOTAL_SOURCE_BYTES)
    throw new DocumentProblem(`Die Gesamtgröße aller Quelldateien wäre ${mebibytes(existing + added)}. Möglich sind bis zu ${mebibytes(MAX_TOTAL_SOURCE_BYTES)}.`, { keepsCurrent: true })
}
