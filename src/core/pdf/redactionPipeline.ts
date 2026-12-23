// Core module: the worker steps of the precise redaction (T26.4, Teil A steps 1–6).
// Free of UI and browser document APIs, so they run in the export worker; pdf.js
// (page images, text) stays with the caller. Messages carry bytes and plain data only.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, degrees } from 'pdf-lib'
import { isComment, isField, type Overlay } from '../model'
import type { DocumentPage } from '../pages'
import { validateRedactions } from '../redactions'
import { FontCleanError, cleanFonts, type FontCleanFailure } from '../redaction/fontClean'
import { cleanImages } from '../redaction/imageMetadata'
import { originalsToDrop } from '../redaction/sharedObjects'
import { removeUnderAreas, type PagePlan, type RemovalArea } from '../redaction/remove'
import { withReadableImages } from '../redaction/readableImages'
import { withoutHints, type KeptHints } from '../redaction/fieldHints'
import { deriveCanaries, verifyRedaction, type Residue, type VerifyFinding } from '../redaction/verify'
import { composePages, exportPageDocument } from './pageOperations'
import { withoutTellingNames } from './propertyNames'
import { SharedObjectsError } from './redactionSafety'
import { isSecure, type DocumentSnapshot } from './documentOutput'
import { exportPdf } from './exportPdf'
import { writeRasterSource } from './rasterSource'
import { reframeArea } from '../sourceText/pageBounds'
import { MessageError, msg } from '../../i18n'

export const MIXED_OVERLAP = msg('export.mixedOverlap')

export interface ComposedRedaction {
  /** All pages, with the additions that reach into an area drawn into the page. */
  composite: Uint8Array
  /** The composite after removal: precise pages changed, fallback pages as they were. */
  removed: Uint8Array
  /** One plan per page with an area, by `DocumentPage.id`. */
  plans: PagePlan[]
  /** Additions drawn into the pages (they reach into an area); all others stay additions. */
  burned: string[]
  areas: RemovalArea[]
  /** Stream data that must not be in the finished file (see `RemovalResult.vanish`). */
  vanish: Uint8Array[]
  /** Pages with form fields of the file: as an image they can no longer be filled in. */
  fieldPages: number[]
}

/** Pages carrying a form field of their own. */
async function pagesWithFields(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  return doc.getPages().flatMap((page, index) => {
    const annots = page.node.lookup(PDFName.of('Annots'))
    return annots instanceof PDFArray && annots.asArray().some(ref => { const annot = doc.context.lookup(ref); return annot instanceof PDFDict && annot.lookup(PDFName.of('Subtype')) === PDFName.of('Widget') }) ? [index] : []
  })
}

const PAINTED = new Set<VerifyFinding['kind']>(['glyph', 'image', 'path', 'shading', 'pattern', 'inline-image', 'annotation', 'unreadable'])

/** Empty pages with the same frames, so an addition is drawn exactly where it would be drawn on the real page. */
async function skeleton(pages: readonly DocumentPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  for (const p of pages) {
    const page = doc.addPage([p.box.width, p.box.height])
    page.setMediaBox(p.box.x, p.box.y, p.box.width, p.box.height)
    page.setRotation(degrees(p.rotation))
    page.node.set(PDFName.of('UserUnit'), PDFNumber.of(p.unit))
  }
  return doc.save()
}

/**
 * Does the addition draw anything into an area of its page? Measured with the
 * verifier's own paint counter on the addition alone, so every kind of addition
 * counts the same way; what it cannot read counts as touching (fail closed).
 */
async function touching(overlay: Overlay, frames: Uint8Array, pageIds: readonly string[], areas: readonly RemovalArea[]): Promise<boolean> {
  const pageIndex = pageIds.indexOf(overlay.pageId), own = areas.filter(a => a.pageIndex === pageIndex)
  if (!own.length) return false
  const drawn = await exportPdf(frames, [overlay], pageIds)
  const report = await verifyRedaction(drawn, own, { texts: [] })
  return report.findings.some(f => PAINTED.has(f.kind) && (!('pageIndex' in f) || f.pageIndex === pageIndex))
}

const overlapping = (a: RemovalArea, b: RemovalArea) => a.pageIndex === b.pageIndex && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** Steps 1–4: compose the pages with the touching additions, then remove what lies under the areas. */
export async function composeRedaction({ original, state }: DocumentSnapshot): Promise<ComposedRedaction> {
  const pages = state.pages ?? [], marks = state.redactions ?? [], pageIds = pages.map(p => p.id)
  validateRedactions(marks, pages)
  const areas: RemovalArea[] = marks.map(m => ({ pageIndex: pageIds.indexOf(m.pageId), x: m.x, y: m.y, width: m.width, height: m.height, fill: m.fill, ...(m.margin ? { margin: m.margin } : {}), ...(m.exact ? {} : m.origin === 'text' && !m.adjusted ? { fromText: true } : { byHand: true }) }))
  if (areas.some((a, n) => areas.some((b, m) => m > n && a.fill !== b.fill && overlapping(a, b)))) throw new MessageError(MIXED_OVERLAP)
  const affected = new Set(marks.map(m => m.pageId)), frames = await skeleton(pages), burned: Overlay[] = []
  for (const overlay of state.overlays) {
    if (isComment(overlay) || isField(overlay) || !affected.has(overlay.pageId)) continue
    if (await touching(overlay, frames, pageIds, areas)) burned.push(overlay)
  }
  const composite = await exportPageDocument(original, state.pageSources ?? [], pages, burned, { formValues: state.formValues, secure: isSecure(state) })
  const removed = await removeUnderAreas(await withReadableImages(composite, areas), areas, { pageIds })
  return { composite, removed: removed.bytes, plans: removed.plans, burned: burned.map(o => o.id), areas: removed.areas, vanish: removed.vanish, fieldPages: await pagesWithFields(removed.bytes) }
}

export interface RasterRow { pageIndex: number; png: Uint8Array }
export interface FinishInput {
  removed: Uint8Array
  pages: DocumentPage[]
  rasters: RasterRow[]
  areas: RemovalArea[]
  canaries: string[]
  vanish: Uint8Array[]
}
export type FinishOutput =
  | { kind: 'done'; bytes: Uint8Array; findings: VerifyFinding[]; residues?: Residue[]
    /** Redacted words are left in hints of kept fields: `bytes` and the findings are the file without them, this is the one with them. */
    hints?: KeptHints }
  /** Nothing applied: these fonts cannot be cleaned. */
  | { kind: 'fonts'; failures: FontCleanFailure[] }
  /** Nothing applied: these pages draw an original that has to go with a page that becomes an image. */
  | { kind: 'shared'; pageIndices: number[] }

/** Pages as they stand in the composite (one per page, same order and frames). */
const compositePages = (pages: readonly DocumentPage[]): DocumentPage[] =>
  pages.map((page, index) => ({ ...page, sourceId: 'original', sourceIndex: index, ocr: undefined }))

/** Steps 4–6: fallback pages as images, secure composition, fonts cleaned across the file, then the verifier. */
export async function finishRedaction({ removed, pages, rasters, areas, canaries, vanish }: FinishInput): Promise<FinishOutput> {
  const base = compositePages(pages)
  let composed: DocumentPage[] = base, sources: { id: string; bytes: ArrayBuffer }[] = []
  if (rasters.length) {
    const written = await writeRasterSource(rasters.map(row => ({ page: base[row.pageIndex], png: row.png })))
    const replaced = new Map(written.replacements.map(page => [page.id, page]))
    composed = base.map(page => replaced.get(page.id) ?? page)
    sources = [written.source]
  }
  const drop = rasters.length ? originalsToDrop(await PDFDocument.load(removed, { updateMetadata: false }), rasters.map(row => row.pageIndex), areas) : undefined
  let output: Uint8Array, bytes: Uint8Array
  try { output = await composePages(removed, sources, composed, { secure: true, labelPages: base, drop }) } catch (error) {
    if (error instanceof SharedObjectsError && error.pageIndices.length) return { kind: 'shared', pageIndices: [...error.pageIndices] }
    throw error
  }
  try { bytes = (await cleanFonts(output)).bytes } catch (error) {
    if (error instanceof FontCleanError) return { kind: 'fonts', failures: error.failures }
    throw error
  }
  await refuseKept(bytes, vanish)
  // After the check for kept originals, which compares bytes: a cleaned original would no longer be recognised.
  bytes = await cleanImages(bytes)
  if (canaries.length) bytes = await withoutTellingNames(bytes, deriveCanaries(canaries)) ?? bytes
  // Every canary is searched; only a word's occurrence as a whole name or a field's name is structure (Codex review 15).
  const asked = areas.flatMap(area => area.asked ? [{ ...area, ...area.asked }] : [])
  const check = async () => {
    const report = await verifyRedaction(bytes, areas, { texts: canaries, structural: true })
    // An area by hand that was shortened for the letters beside it: all else has to be gone from the whole of it.
    const rest = asked.length ? (await verifyRedaction(bytes, asked, { texts: [] })).findings.filter(({ kind }) => !['glyph', 'width-residue', 'font'].includes(kind)) : []
    return { ...report, ok: report.ok && !rest.length, findings: [...report.findings, ...rest] }
  }
  let report = await check()
  // A word left in hints is the person's choice, also where the check passes over it (a name that is the word itself, other
  // capitals); the file without them has to pass the same check.
  const cleaned = canaries.length ? await withoutHints(bytes, deriveCanaries(canaries)) : undefined
  if (cleaned) { bytes = cleaned.bytes; report = await check() }
  // Said by the names the person knows, not by the neutral ones.
  const known = (name: string) => name.split('.').map(part => cleaned?.kept.renamed.get(part) ?? part).join('.')
  const residues = report.residues?.map(residue => residue.kind === 'field' ? { ...residue, name: known(residue.name) } : residue)
  return { kind: 'done', bytes, ...(cleaned ? { hints: cleaned.kept } : {}), findings: report.findings, ...(residues ? { residues } : {}) }
}

export const KEPT_ORIGINAL = msg('export.keptOriginal')
/** An original under an area must not survive through another drawing of it (a clip there may hide the redacted part). */
async function refuseKept(bytes: Uint8Array, vanish: readonly Uint8Array[]) {
  if (!vanish.length) return
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])
  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFRawStream && vanish.some(v => same(v, object.contents))) throw new MessageError(KEPT_ORIGINAL)
}

export interface AppliedCheck {
  /** Redacted pages verified again (page indices). */
  checked: number[]
  /** Checked pages with something under an area again. */
  residue: number[]
  /** Redacted pages that became a page image. */
  raster: number[]
}

/**
 * The export check (Teil B): the verifier of the redaction on the pages as they are now,
 * without additions (they may lie anywhere after the redaction). Fonts are not judged here:
 * pages added later bring their own. Areas are stored in the frame of the run that applied
 * them; a page turned, cropped or scaled since is checked with them mapped into its frame now.
 * Null without redacted pages.
 */
export async function checkAppliedRedactions({ original, state }: DocumentSnapshot): Promise<AppliedCheck | null> {
  const pages = state.pages ?? []
  const redacted = pages.flatMap((page, index) => page.redaction ? [{ page, index, redaction: page.redaction }] : [])
  if (!redacted.length) return null
  const result: AppliedCheck = { checked: redacted.map(r => r.index), residue: [], raster: redacted.filter(r => r.redaction.as === 'raster').map(r => r.index) }
  const base = await exportPageDocument(original, state.pageSources ?? [], pages, [], { formValues: state.formValues, secure: isSecure(state) })
  const areas: RemovalArea[] = redacted.flatMap(r => r.redaction.areas.map(a => ({ ...reframeArea(a, r.redaction.frame, r.page), pageIndex: r.index })))
  const report = await verifyRedaction(base, areas, { texts: [] })
  const residue = new Set<number>()
  for (const finding of report.findings) {
    if (finding.kind === 'font') continue
    if ('pageIndex' in finding) { if (result.checked.includes(finding.pageIndex)) residue.add(finding.pageIndex) } else result.checked.forEach(index => residue.add(index))
  }
  result.residue = [...residue].sort((a, b) => a - b)
  return result
}
