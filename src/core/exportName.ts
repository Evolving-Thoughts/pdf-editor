// The export's file name (framework-free, ADR-004): a name that says what happened, so the
// export never lies beside the original under the same name.
import type { EditorState } from './model'
import type { DocumentPage } from './pages'
import { isSecure } from './pdf/documentOutput'
import type { Locale } from '../i18n/locale'

/** What the export holds compared to the opened file. */
export type ExportChange = 'redacted' | 'edited' | 'unchanged'

export const MAX_NAME_LENGTH = 120
const FALLBACK: Record<Locale, string> = { de: 'Dokument', en: 'Document' }
const EXTENSION = /\.pdf$/i
// Spelled as everywhere in the app: file systems, browsers and mail keep „ä“; the older „ae“ is still recognised. Either
// language's ending counts as there (T30.2), so a German export opened in English never ends in „-geschwärzt-redacted“.
const ADD: Record<Locale, Record<Exclude<ExportChange, 'unchanged'>, string>> = {
  de: { redacted: '-geschwärzt', edited: '-bearbeitet' },
  en: { redacted: '-redacted', edited: '-edited' },
}
const PRESENT: Record<Exclude<ExportChange, 'unchanged'>, RegExp> = {
  redacted: /[-_ ](?:geschw(?:ae|ä)rzt|redacted)$/i,
  edited: /[-_ ](?:bearbeitet|edited)$/i,
}
// eslint-disable-next-line no-control-regex
const REFUSED = /[\\/:*?"<>|\u0000-\u001f\u007f]/g
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

/** Without the extension, refused characters replaced, no spaces or dots at the end. */
function plainName(name: string): string {
  return name.trim().replace(EXTENSION, '').replace(REFUSED, '-').replace(/[\s.]+$/, '').trim()
}
/** Also no doubled dashes and no dash beside a space or at an end (T26.11): „Vertrag- final--“ is „Vertrag final“. */
function baseName(name: string): string {
  return plainName(name)
    .replace(/(\s*-+\s*)+/g, run => (/\s/.test(run) ? ' ' : '-'))
    .replace(/[\s.-]+$/, '').replace(/^[\s-]+/, '')
}

/** Whole characters only: an emoji is never cut in half. */
const clip = (base: string, room: number) => Array.from(base).slice(0, room).join('')

const meaningful = (base: string) => /[^\s.\-_]/.test(base)

/**
 * „Mietvertrag-geschwärzt.pdf“ after a redaction, „Mietvertrag-bearbeitet.pdf“ after other edits; in English „-redacted“
 * and „-edited“. Without edits the export carries the same content, so it keeps the original name.
 */
export function suggestExportName(original: string, change: ExportChange, locale: Locale): string {
  let base = baseName(original)
  if (!meaningful(base)) base = FALLBACK[locale]
  if (change === 'redacted') base = base.replace(PRESENT.edited, '')
  if (change !== 'unchanged' && !PRESENT[change].test(base)) base += ADD[locale][change]
  return `${clip(base, MAX_NAME_LENGTH - 4)}.pdf`
}

/** The typed name as a file name, and what had to change for it, said under the field. Spaces at the ends and the added `.pdf` are expected and not said. */
export interface CheckedName {
  name: string
  /** Refused characters that were typed, each once in typed order; each became „-“, or a space where a space was beside it. */
  replaced: string[]
  /** Control characters (line breaks, tabs) became „-“ too. */
  controls: boolean
  /** Doubled dashes or dashes beside a space or at an end were taken out (T26.11). */
  tidied: boolean
  /** The suggestion is used: the field was empty, or nothing usable was left. */
  suggested: 'empty' | 'unusable' | null
  /** Cut to `MAX_NAME_LENGTH`. */
  shortened: boolean
}

export function checkExportName(input: string, suggestion: string): CheckedName {
  const base = baseName(input)
  if (!meaningful(base)) return { name: suggestion, replaced: [], controls: false, suggested: input.trim() ? 'unusable' : 'empty', tidied: false, shortened: false }
  const refused = [...input.trim().replace(EXTENSION, '').matchAll(REFUSED)].map(match => match[0])
  const extension = input.trim().match(EXTENSION)?.[0] ?? '.pdf'
  const room = MAX_NAME_LENGTH - extension.length
  return {
    name: `${clip(base, room)}${extension}`,
    replaced: [...new Set(refused.filter(character => !CONTROL.test(character)))],
    controls: refused.some(character => CONTROL.test(character)),
    tidied: base !== plainName(input),
    suggested: null,
    shortened: Array.from(base).length > room,
  }
}


/** A page of the file as it was opened: what turning, removing and resizing change. */
export type OpenedPage = Pick<DocumentPage, 'box' | 'unit' | 'rotation'>

/**
 * Whether the export differs from the opened file. History covers edits made now; the state covers
 * edits restored from a draft, `asOpened` (the file's own pages) turned or removed pages (T26.14). Pending redactions never reach the export.
 */
export function exportChange(state: EditorState, undoable: boolean, asOpened?: readonly OpenedPage[]): ExportChange {
  if (isSecure(state)) return 'redacted'
  const pages = state.pages ?? []
  const restored = state.overlays.length > 0
    || Object.keys(state.formValues ?? {}).length > 0
    || state.metadata !== undefined
    || (state.pageSources?.length ?? 0) > 1
    || pages.some((page, index) => page.sourceId !== 'original' || page.sourceIndex !== index || page.cropped || page.revisionOf || page.ocr?.length)
    || (!!asOpened && (pages.length !== asOpened.length || pages.some((page, index) =>
      page.rotation !== asOpened[index].rotation || page.unit !== asOpened[index].unit || JSON.stringify(page.box) !== JSON.stringify(asOpened[index].box))))
  return undoable || restored ? 'edited' : 'unchanged'
}
