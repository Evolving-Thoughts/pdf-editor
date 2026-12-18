// Core module: the export steps in their fixed order, free of UI and of browser
// document APIs, so the same code runs in the export worker (T21).
import { compressPdf, checkExportAbort, type CompressionPreset, type CompressionResult, type ImageEncoder } from './compressPdf'
import { optimizePdfStructure, type OptimizationResult } from './optimizePdf'
import { compressToTarget, type TargetOutcome } from './targetSize'
import { applyMetadata, effectiveField, hasMetadataEdit, METADATA_FIELDS, readMetadata, type MetadataEdit } from './metadata'
import { exportPageDocument, keepsPageTree } from './pageOperations'
import { isSecure, type DocumentSnapshot } from './documentOutput'
import { cleanMetadata, reduceForms } from './exportCleanup'
import { outputSignature } from './signedSources'
import { carriesXfa } from './acroForm'
import { PDFDocument } from 'pdf-lib'
import { isField, type Overlay } from '../model'
import type { DocumentPage, PageSource } from '../pages'
import { MessageError, msg } from '../../i18n'

/** `target`: at most this many bytes, as mild as possible and never below the readability floor (T39.6). */
export type ExportSize = { mode: 'none' } | { mode: 'structure' } | { mode: 'images'; preset: CompressionPreset } | { mode: 'target'; bytes: number }

/** What the person chose in the export dialog. `reduceForms` and `cleanMetadata` (T39.9) change every output. */
export interface ExportChoices {
  size: ExportSize
  reduceForms?: boolean
  cleanMetadata?: boolean
  /** Without the foil: only the pages as they are, for pages as pictures (T39.11). Applied redactions are page content. */
  foil?: boolean
}

export interface ExportRequest extends DocumentSnapshot, ExportChoices {}

export interface ExportResult {
  original: Uint8Array
  compression?: CompressionResult
  optimization?: OptimizationResult
  target?: TargetOutcome
}

export type ExportProgress =
  | { stage: 'compose' }
  /** Fields become page content, or the information about the file goes (T39.9). */
  | { stage: 'cleanup' }
  | { stage: 'structure' }
  | { stage: 'images'; done: number; total: number }
  /** One pass of the search for the target size: which pass, and its images. */
  | { stage: 'target'; attempt: number; done: number; total: number }

/** A rebuilt document starts empty, so its info is carried over. After a redaction
 * nothing is carried: that info may describe what was blacked out. */
async function finalMetadata({ original, state }: DocumentSnapshot, output: Uint8Array, rebuilt: boolean): Promise<Uint8Array> {
  const edit = state.metadata
  if (!rebuilt && !hasMetadataEdit(edit)) return output
  const fields: MetadataEdit['fields'] = {}
  if (rebuilt && !isSecure(state)) {
    const known = await readMetadata(original)
    for (const field of METADATA_FIELDS) {
      const text = effectiveField(known.fields[field])
      if (text) fields[field] = text
    }
  }
  const merged: MetadataEdit = { ...edit, fields: { ...fields, ...edit?.fields } }
  return hasMetadataEdit(merged) ? (await applyMetadata(output, merged)).bytes : output
}

/** Chosen pages as their own file. Info is not carried over, but a decision about it holds here too. */
export async function extractPages({ original, state }: DocumentSnapshot, ids: readonly string[]): Promise<Uint8Array> {
  if (state.redactions?.length) throw new MessageError(msg('export.redactionsPending'))
  const chosen = new Set(ids), pages = (state.pages ?? []).filter(page => chosen.has(page.id))
  await refuseFieldsInSigned(original, state.pageSources ?? [], pages, state.overlays.filter(overlay => chosen.has(overlay.pageId)))
  const bytes = await exportPageDocument(original, state.pageSources ?? [], state.pages ?? [], state.overlays, { pageId: ids, formValues: state.formValues, secure: isSecure(state) })
  return hasMetadataEdit(state.metadata) ? (await applyMetadata(bytes, state.metadata!)).bytes : bytes
}

/**
 * New form fields never go into a signed document (T39.4): the tool refuses them, and the export checks again, so a field
 * set while the check was still running, or kept in a draft, cannot slip through. The same rule as the tool: every file of
 * the output counts, and one that cannot be checked counts as signed (`outputSignature`, Review Codex r2 6).
 */
async function refuseFieldsInSigned(original: Uint8Array, sources: readonly PageSource[], pages: readonly DocumentPage[], overlays: readonly Overlay[]) {
  if (!overlays.some(isField)) return
  const answer = await outputSignature(original, sources, pages)
  if (answer === 'signed') throw new MessageError(msg('fields.refusal.signed'))
  if (answer === 'unknown') throw new MessageError(msg('fields.refusal.unknown'))
  // Nor into an XFA form (Gemini review 7): a field pasted from another document would land beside the XFA data.
  if (pages.some(page => page.hasXfa) || await anyXfa(original, sources, pages)) throw new MessageError(msg('fields.refusal.xfa'))
}
/** Whether a file the output takes pages from is an XFA form; one that cannot be read counts as one. */
async function anyXfa(original: Uint8Array, sources: readonly PageSource[], pages: readonly DocumentPage[]): Promise<boolean> {
  const used = new Set(pages.flatMap(page => [page.sourceId, ...(page.revisionOf ? [page.revisionOf] : [])]))
  const files = [...(used.has('original') ? [original] : []), ...sources.filter(source => used.has(source.id)).map(source => new Uint8Array(source.bytes))]
  for (const bytes of files) {
    try { if (carriesXfa(await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }))) return true } catch { return true }
  }
  return false
}

export async function runExport(
  request: ExportRequest,
  encodeImage: ImageEncoder,
  options: { signal?: AbortSignal; onProgress?: (progress: ExportProgress) => void } = {},
): Promise<ExportResult> {
  const { signal, onProgress } = options
  checkExportAbort(signal)
  onProgress?.({ stage: 'compose' })
  const { original: input, state } = request, secure = isSecure(state), pages = state.pages ?? []
  const keptTree = await keepsPageTree(input, pages, secure)
  const overlays = request.foil === false ? [] : state.overlays
  await refuseFieldsInSigned(input, state.pageSources ?? [], pages, overlays)
  const exported = await exportPageDocument(input, state.pageSources ?? [], pages, overlays, { formValues: state.formValues, secure, keptTree })
  checkExportAbort(signal)
  let original = await finalMetadata(request, exported, !keptTree)
  checkExportAbort(signal)
  if (request.reduceForms || request.cleanMetadata) onProgress?.({ stage: 'cleanup' })
  if (request.reduceForms) original = (await reduceForms(original)).bytes
  checkExportAbort(signal)
  if (request.cleanMetadata) original = await cleanMetadata(original)
  checkExportAbort(signal)
  if (request.size.mode === 'structure') {
    onProgress?.({ stage: 'structure' })
    return { original, optimization: await optimizePdfStructure(original, { signal }) }
  }
  if (request.size.mode === 'images') {
    const compression = await compressPdf(original, request.size.preset, encodeImage, {
      signal,
      onProgress: (done, total) => onProgress?.({ stage: 'images', done, total }),
    })
    return { original, compression }
  }
  if (request.size.mode === 'target') {
    const target = await compressToTarget(original, request.size.bytes, encodeImage, {
      signal,
      onProgress: ({ attempt, done, total }) => onProgress?.({ stage: 'target', attempt, done, total }),
    })
    return { original, target }
  }
  return { original }
}
