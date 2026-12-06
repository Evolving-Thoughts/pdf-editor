/**
 * Precise redaction, text part (T26.2): plans every page with an area and removes
 * what lies under the areas from the pages it fully understands; any other page
 * gets a typed fallback reason and stays untouched (it becomes an image in T26.4).
 * Framework- and DOM-free, runs in the export worker. The original bytes are never
 * changed; copies replace shared forms and images, unreachable objects are dropped.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream, type PDFObject, type PDFPage } from 'pdf-lib'
import { contentOf, StreamResources, walk, pdfNumber, type PageScope } from './removeContent'
import { RemovalFonts } from './removeFonts'
import { boundsOf, IDENTITY, overlaps, quad, compose, type Box, type Matrix, type RemovalArea, userBox } from './removeGeometry'
import type { AreaBox } from './removeImages'
import { Fallback, fallback, type PagePlan, type RemovedCounts } from './removePlan'
import { bytesOf, CONTENT_LIMIT, decode, latin1 } from './removeStreams'
import { stripStructure } from './removeStructure'

export { FALLBACK_REASONS, type FallbackReason, type PagePlan, type RemovedCounts } from './removePlan'
export type { RemovalArea } from './removeGeometry'

export interface RemovalOptions {
  /** Ids for the plans, by page index (default: the index as text). */
  pageIds?: readonly string[]
  /** Paint each area as a filled bar on precise pages (default true). */
  paintBars?: boolean
}
export interface RemovalResult { bytes: Uint8Array; plans: PagePlan[] }

const toBox = (rect: { x: number; y: number; width: number; height: number }): Box => ({ x0: rect.x, y0: rect.y, x1: rect.x + rect.width, y1: rect.y + rect.height })

/** The matrix that maps an appearance stream into its annotation rectangle (ISO 32000, 12.5.5). */
function appearanceMatrix(form: PDFRawStream, rect: Box): Matrix {
  const numbers = (key: string) => { const v = form.dict.lookup(PDFName.of(key)); return v instanceof PDFArray ? v.asArray().map(x => Number(form.dict.context.lookup(x)?.toString())) : undefined }
  const bbox = numbers('BBox'), matrix = (numbers('Matrix') ?? [...IDENTITY]) as unknown as Matrix
  if (!bbox || bbox.length !== 4 || !bbox.every(Number.isFinite) || matrix.length !== 6 || !matrix.every(Number.isFinite)) return fallback('annotation-appearance', 'Eine Anmerkung hat eine ungültige Erscheinung.')
  const b = boundsOf(quad(matrix, { x0: bbox[0], y0: bbox[1], x1: bbox[2], y1: bbox[3] }))
  const sx = b.x1 - b.x0 > 1e-9 ? (rect.x1 - rect.x0) / (b.x1 - b.x0) : 1, sy = b.y1 - b.y0 > 1e-9 ? (rect.y1 - rect.y0) / (b.y1 - b.y0) : 1
  return compose(matrix, [sx, 0, 0, sy, rect.x0 - b.x0 * sx, rect.y0 - b.y0 * sy])
}

/** Annotations stay as they are in this ticket: one that touches an area, or draws into one, sends the page to the fallback. */
function checkAnnotations(page: PDFPage, scope: PageScope) {
  const annots = page.node.lookup(PDFName.of('Annots'))
  if (annots === undefined) return
  if (!(annots instanceof PDFArray)) fallback('annotation-appearance', 'Die Anmerkungen der Seite sind nicht lesbar.')
  for (const ref of annots.asArray()) {
    const annot = page.doc.context.lookup(ref)
    if (!(annot instanceof PDFDict)) continue
    const r = annot.lookup(PDFName.of('Rect')), values = r instanceof PDFArray ? r.asArray().map(v => Number(annot.context.lookup(v)?.toString())) : []
    if (values.length !== 4 || !values.every(Number.isFinite)) fallback('annotation-appearance', 'Eine Anmerkung hat kein gültiges Rechteck.')
    const rect = { x0: Math.min(values[0], values[2]), y0: Math.min(values[1], values[3]), x1: Math.max(values[0], values[2]), y1: Math.max(values[1], values[3]) }
    if (scope.areas.some(a => overlaps(quad(IDENTITY, rect), a.box))) fallback('annotation-appearance', 'Eine Anmerkung liegt in einem Bereich.')
    const ap = annot.lookup(PDFName.of('AP'))
    if (!(ap instanceof PDFDict)) continue
    for (const key of ['N', 'R', 'D']) {
      const value = ap.lookup(PDFName.of(key))
      const forms = value instanceof PDFRawStream ? [value] : value instanceof PDFDict ? value.values().map(v => annot.context.lookup(v)).filter((v): v is PDFRawStream => v instanceof PDFRawStream) : []
      for (const form of forms) {
        try {
          const own = form.dict.lookup(PDFName.of('Resources'))
          const probe: PageScope = { ...scope, counts: { glyphs: 0, images: 0, paths: 0, annotations: 0 }, marked: [] }
          const text = latin1(decode(form, CONTENT_LIMIT, 'annotation-appearance', 'annotation-appearance'))
          if (walk(probe, text, new StreamResources(own instanceof PDFDict ? own : undefined, annot.context), appearanceMatrix(form, rect), 1).changed) fallback('annotation-appearance', 'Eine Erscheinung zeichnet in einen Bereich.')
        } catch (error) {
          if (error instanceof Fallback && error.reason !== 'annotation-appearance') fallback('annotation-appearance', error.message)
          throw error
        }
      }
    }
  }
}

/** Reads and rewrites one page; changes reach the page only through `apply`, after everything was understood. */
function planPage(page: PDFPage, areas: readonly AreaBox[], fonts: RemovalFonts, paintBars: boolean) {
  const counts: RemovedCounts = { glyphs: 0, images: 0, paths: 0, annotations: 0 }
  const scope: PageScope = { areas, fonts, counts, marked: [] }
  const context = page.doc.context
  const resources = new StreamResources(page.node.Resources(), context)
  const walked = walk(scope, contentOf(page.node.lookup(PDFName.of('Contents')), context), resources, IDENTITY, 0)
  checkAnnotations(page, scope)
  return {
    counts,
    apply() {
      const bars = paintBars ? areas.map(a => `q ${a.fill === 'white' ? '1' : '0'} g ${pdfNumber(a.box.x0)} ${pdfNumber(a.box.y0)} ${pdfNumber(a.box.x1 - a.box.x0)} ${pdfNumber(a.box.y1 - a.box.y0)} re f Q`).join('\n') : ''
      if (walked.changed || bars) {
        const text = bars ? `q\n${walked.text}\n${'Q\n'.repeat(walked.depth + 1)}${bars}\n` : walked.text
        page.node.set(PDFName.of('Contents'), context.register(context.flateStream(bytesOf(text))))
      }
      const own = resources.result()
      if (resources.changed && own) page.node.set(PDFName.of('Resources'), own)
      stripStructure(page.doc, page.ref, scope.marked)
    },
  }
}

/** Drops every object no longer reachable from the trailer, so nothing removed stays behind in the file. */
export function dropUnreachable(doc: PDFDocument) {
  const reached = new Set<PDFRef>(), stack: PDFObject[] = Object.values(doc.context.trailerInfo).filter((v): v is PDFObject => !!v)
  while (stack.length) {
    const value = stack.pop()!
    if (value instanceof PDFRef) { if (!reached.has(value)) { reached.add(value); const target = doc.context.lookup(value); if (target) stack.push(target) } }
    else if (value instanceof PDFDict) stack.push(...value.values())
    else if (value instanceof PDFArray) stack.push(...value.asArray())
    else if (value instanceof PDFStream) stack.push(value.dict)
  }
  for (const [ref] of doc.context.enumerateIndirectObjects()) if (!reached.has(ref)) doc.context.delete(ref)
}

export async function removeUnderAreas(bytes: Uint8Array, areas: readonly RemovalArea[], options: RemovalOptions = {}): Promise<RemovalResult> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  if (doc.isEncrypted) throw new Error('Verschlüsselte Dateien werden vor dem Schwärzen entsperrt.')
  const pages = doc.getPages()
  for (const area of areas) {
    if (!Number.isInteger(area.pageIndex) || area.pageIndex < 0 || area.pageIndex >= pages.length || ![area.x, area.y, area.width, area.height].every(Number.isFinite) || area.width <= 0 || area.height <= 0)
      throw new Error('Ein Schwärzungsbereich passt zu keiner Seite.')
  }
  const fonts = new RemovalFonts(), plans: PagePlan[] = []
  let precise = 0
  for (const index of [...new Set(areas.map(a => a.pageIndex))].sort((a, b) => a - b)) {
    const page = pages[index], pageId = options.pageIds?.[index] ?? String(index)
    const boxes = areas.filter(a => a.pageIndex === index).map(a => ({ box: userBox(a, page.node, toBox(page.getMediaBox()), toBox(page.getCropBox()), page.getRotation().angle), fill: a.fill }))
    try {
      const plan = planPage(page, boxes, fonts, options.paintBars ?? true)
      plan.apply()
      plans.push({ kind: 'precise', pageId, removed: plan.counts })
      precise++
    } catch (error) {
      plans.push({ kind: 'raster', pageId, reason: error instanceof Fallback ? error.reason : 'unknown-operator' })
    }
  }
  if (!precise) return { bytes, plans }
  dropUnreachable(doc)
  return { bytes: new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false })), plans }
}
