// The export's file name (framework-free, ADR-004): a name that says what happened, so the
// export never lies beside the original under the same name.
import type { EditorState } from './model'
import { isSecure } from './pdf/documentOutput'

/** What the export holds compared to the opened file. */
export type ExportChange = 'redacted' | 'edited' | 'unchanged'

export const MAX_NAME_LENGTH = 120
const FALLBACK = 'Dokument'
const EXTENSION = /\.pdf$/i
const SUFFIX: Record<Exclude<ExportChange, 'unchanged'>, { add: string; present: RegExp }> = {
  redacted: { add: '-geschwaerzt', present: /[-_ ]geschw(ae|ä)rzt$/i },
  edited: { add: '-bearbeitet', present: /[-_ ]bearbeitet$/i },
}
// eslint-disable-next-line no-control-regex
const REFUSED = /[\\/:*?"<>|\u0000-\u001f\u007f]/g

/** Without the extension, refused characters replaced, no spaces or dots at the end. */
function baseName(name: string): string {
  return name.trim().replace(EXTENSION, '').replace(REFUSED, '-').replace(/[\s.]+$/, '').trim()
}

/** Whole characters only: an emoji is never cut in half. */
const clip = (base: string, room: number) => Array.from(base).slice(0, room).join('')

const meaningful = (base: string) => /[^\s.\-_]/.test(base)

/**
 * „Mietvertrag-geschwaerzt.pdf“ after a redaction, „Mietvertrag-bearbeitet.pdf“ after other edits.
 * Without edits the export carries the same content, so it keeps the original name.
 */
export function suggestExportName(original: string, change: ExportChange): string {
  let base = baseName(original)
  if (!meaningful(base)) base = FALLBACK
  if (change === 'redacted') base = base.replace(SUFFIX.edited.present, '')
  if (change !== 'unchanged' && !SUFFIX[change].present.test(base)) base += SUFFIX[change].add
  return `${clip(base, MAX_NAME_LENGTH - 4)}.pdf`
}

/** The typed name as a file name: refused characters replaced, `.pdf` added, the suggestion when nothing usable is left. */
export function exportFileName(input: string, suggestion: string): string {
  const base = baseName(input)
  if (!meaningful(base)) return suggestion
  const extension = input.trim().match(EXTENSION)?.[0] ?? '.pdf'
  return `${clip(base, MAX_NAME_LENGTH - extension.length)}${extension}`
}

/**
 * Whether the export differs from the opened file. History covers edits made now; the state covers
 * edits restored from a draft. Pending redactions never reach the export.
 */
export function exportChange(state: EditorState, undoable: boolean): ExportChange {
  if (isSecure(state)) return 'redacted'
  const pages = state.pages ?? []
  const restored = state.overlays.length > 0
    || Object.keys(state.formValues ?? {}).length > 0
    || state.metadata !== undefined
    || (state.pageSources?.length ?? 0) > 1
    || pages.some((page, index) => page.sourceId !== 'original' || page.sourceIndex !== index || page.cropped || page.revisionOf || page.ocr?.length)
  return undoable || restored ? 'edited' : 'unchanged'
}
