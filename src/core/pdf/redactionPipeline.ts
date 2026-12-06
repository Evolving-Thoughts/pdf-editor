// Core module: the worker steps of the precise redaction (T26.4, Teil A steps 1–6).
// Free of UI and browser document APIs, so they run in the export worker; pdf.js
// (page images, text) stays with the caller. Messages carry bytes and plain data only.
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString, degrees, type PDFObject } from 'pdf-lib'
import { isComment, type Overlay } from '../model'
import type { DocumentPage } from '../pages'
import { validateRedactions } from '../redactions'
import { FontCleanError, cleanFonts, type FontCleanFailure } from '../redaction/fontClean'
import { removeUnderAreas, type PagePlan, type RemovalArea } from '../redaction/remove'
import { isGeneratedName } from '../redaction/canary'
import { verifyRedaction, type VerifyFinding } from '../redaction/verify'
import { composePages, exportPageDocument } from './pageOperations'
import { isSecure, type DocumentSnapshot } from './documentOutput'
import { exportPdf } from './exportPdf'
import { writeRasterSource } from './rasterSource'

export const MIXED_OVERLAP = 'Ein schwarzer und ein weißer Bereich überdecken sich. Bitte so verschieben, dass sie sich nicht überdecken, oder beiden dieselbe Füllung geben.'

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
  const areas: RemovalArea[] = marks.map(m => ({ pageIndex: pageIds.indexOf(m.pageId), x: m.x, y: m.y, width: m.width, height: m.height, fill: m.fill }))
  if (areas.some((a, n) => areas.some((b, m) => m > n && a.fill !== b.fill && overlapping(a, b)))) throw new Error(MIXED_OVERLAP)
  const affected = new Set(marks.map(m => m.pageId)), frames = await skeleton(pages), burned: Overlay[] = []
  for (const overlay of state.overlays) {
    if (isComment(overlay) || !affected.has(overlay.pageId)) continue
    if (await touching(overlay, frames, pageIds, areas)) burned.push(overlay)
  }
  const composite = await exportPageDocument(original, state.pageSources ?? [], pages, burned, { formValues: state.formValues, secure: isSecure(state) })
  const removed = await removeUnderAreas(composite, areas, { pageIds })
  return { composite, removed: removed.bytes, plans: removed.plans, burned: burned.map(o => o.id), areas, vanish: removed.vanish }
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
  | { kind: 'done'; bytes: Uint8Array; findings: VerifyFinding[] }
  /** Nothing applied: these fonts cannot be cleaned. */
  | { kind: 'fonts'; failures: FontCleanFailure[] }

/** Pages as they stand in the composite (one per page, same order and frames). */
export const compositePages = (pages: readonly DocumentPage[]): DocumentPage[] =>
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
  const output = await composePages(removed, sources, composed, { secure: true })
  let bytes: Uint8Array
  try { bytes = (await cleanFonts(output)).bytes } catch (error) {
    if (error instanceof FontCleanError) return { kind: 'fonts', failures: error.failures }
    throw error
  }
  await refuseKept(bytes, vanish)
  const structural = await structuralText(bytes)
  const report = await verifyRedaction(bytes, areas, { texts: canaries.filter(text => !structural.has(squeeze(text))) })
  return { kind: 'done', bytes, findings: report.findings }
}

export const KEPT_ORIGINAL = 'Ein Bild oder Formular unter einem Schwärzungsbereich wird auch an einer anderen Stelle des Dokuments gezeigt, und seine Seite lässt sich nur als Bild schwärzen. Es wurde nichts angewendet.'
/** An original under an area must not survive through another drawing of it (a clip there may hide the redacted part). */
async function refuseKept(bytes: Uint8Array, vanish: readonly Uint8Array[]) {
  if (!vanish.length) return
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])
  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFRawStream && vanish.some(v => same(v, object.contents))) throw new Error(KEPT_ORIGINAL)
}

const squeeze = (text: string) => text.replace(/\s+/g, '').toLocaleLowerCase('de')
/**
 * Names and field names of the finished file, squeezed and lower case. A canary that is
 * one of them („Name“ is /Name, a field called „Name“) would only find that structure,
 * never content: content is shown text, values, metadata, and those are searched. Only
 * whole names count, and resource names pdf-lib makes up (`Helvetica-7098480789`) not at
 * all: the canary check skips them, they say nothing about the document.
 */
async function structuralText(bytes: Uint8Array): Promise<Set<string>> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), out = new Set<string>()
  const add = (text: string) => { if (!isGeneratedName(text)) out.add(squeeze(text)) }
  const visit = (value: PDFObject | undefined, depth = 0) => {
    if (value === undefined || depth > 32) return
    if (value instanceof PDFName) add(value.decodeText())
    else if (value instanceof PDFArray) value.asArray().forEach(v => visit(v, depth + 1))
    else if (value instanceof PDFDict) for (const [key, v] of value.entries()) {
      add(key.decodeText())
      if (key.decodeText() === 'T' && (v instanceof PDFString || v instanceof PDFHexString)) add(v.decodeText())
      visit(v, depth + 1)
    }
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) visit(object instanceof PDFRawStream ? object.dict : object)
  return out
}

export interface AppliedCheck {
  /** Redacted pages verified again (page indices). */
  checked: number[]
  /** Redacted pages turned, cropped or resized since: their stored areas no longer fit. */
  skipped: number[]
  /** Checked pages with something under an area again. */
  residue: number[]
  /** Redacted pages that became a page image. */
  raster: number[]
}

const sameFrame = (page: DocumentPage, frame: NonNullable<DocumentPage['redaction']>['frame']) =>
  page.unit === frame.unit && page.rotation === frame.rotation && (['x', 'y', 'width', 'height'] as const).every(k => Math.abs(page.box[k] - frame.box[k]) < 1e-6)

/**
 * The export check (Teil B): the verifier of the redaction on the pages as they are now,
 * without additions (they may lie anywhere after the redaction). Fonts are not judged here:
 * pages added later bring their own. Null without redacted pages.
 */
export async function checkAppliedRedactions({ original, state }: DocumentSnapshot): Promise<AppliedCheck | null> {
  const pages = state.pages ?? []
  const redacted = pages.flatMap((page, index) => page.redaction ? [{ page, index, redaction: page.redaction }] : [])
  if (!redacted.length) return null
  const fits = redacted.filter(r => sameFrame(r.page, r.redaction.frame))
  const result: AppliedCheck = { checked: fits.map(r => r.index), skipped: redacted.filter(r => !fits.includes(r)).map(r => r.index), residue: [], raster: redacted.filter(r => r.redaction.as === 'raster').map(r => r.index) }
  if (!fits.length) return result
  const base = await exportPageDocument(original, state.pageSources ?? [], pages, [], { formValues: state.formValues, secure: isSecure(state) })
  const areas: RemovalArea[] = fits.flatMap(r => r.redaction.areas.map(a => ({ ...a, pageIndex: r.index })))
  const report = await verifyRedaction(base, areas, { texts: [] })
  const residue = new Set<number>()
  for (const finding of report.findings) {
    if (finding.kind === 'font') continue
    if ('pageIndex' in finding) { if (result.checked.includes(finding.pageIndex)) residue.add(finding.pageIndex) } else result.checked.forEach(index => residue.add(index))
  }
  result.residue = [...residue].sort((a, b) => a - b)
  return result
}
