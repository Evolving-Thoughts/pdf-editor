/**
 * Precise redaction (T26.2, T26.3): plans every page with an area and removes
 * what lies under the areas from the pages it fully understands; any other page
 * gets a typed fallback reason and stays untouched (it becomes an image in T26.4).
 * Framework- and DOM-free, runs in the export worker. The original bytes are never
 * changed; copies replace shared forms and images, unreachable objects are dropped.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream, type PDFObject, type PDFPage } from 'pdf-lib'
import { contentOf, StreamResources, walk, type PageScope } from './removeContent'
import { barContent } from './removeBars'
import { RemovalFonts } from './removeFonts'
import { fitAreas } from './fitAreas'
import { displayToUser, IDENTITY, pixelArea, shownFrame, type Box, type RemovalArea, userBox } from './removeGeometry'
import type { AreaBox } from './removeImages'
import { Fallback, fallback, type PagePlan, type RemovedCounts } from './removePlan'
import { bytesOf } from './removeStreams'
import { stripObjects, stripStructure } from './removeStructure'
import { planAnnotations, scrubReferences } from './removeAnnotations'
import { CopyBook, vanishing } from './removeShared'
import { MessageError, msg } from '../../i18n'

export { FALLBACK_REASONS, type FallbackReason, type PagePlan, type RemovedCounts } from './removePlan'
export type { RemovalArea } from './removeGeometry'

interface RemovalOptions {
  /** Ids for the plans, by page index (default: the index as text). */
  pageIds?: readonly string[]
  /** Paint each area as a filled bar on precise pages (default true). */
  paintBars?: boolean
}
interface RemovalResult {
  bytes: Uint8Array
  plans: PagePlan[]
  /** The areas as they were redacted, in the given order: those from text may be shortened to their lines. */
  areas: RemovalArea[]
  /** Stream data (raw, as in the file) of originals that got a redacted copy: they must not be in the finished file. */
  vanish: Uint8Array[]
}

const toBox = (rect: { x: number; y: number; width: number; height: number }): Box => ({ x0: rect.x, y0: rect.y, x1: rect.x + rect.width, y1: rect.y + rect.height })

/** Reads and rewrites one page; changes reach the page only through `apply`, after everything was understood. */
function planPage(page: PDFPage, frame: Box, areas: readonly AreaBox[], fonts: RemovalFonts, paintBars: boolean, shared: PageScope['shared'], copies: CopyBook, removed: ReadonlySet<PDFRef>, letters?: readonly AreaBox[]) {
  const counts: RemovedCounts = { glyphs: 0, images: 0, paths: 0, annotations: 0 }
  const context = page.doc.context
  const scope: PageScope = { context, frame, areas, letters, fonts, counts, marked: [], shared, copies, touchedGlyphs: [], outlined: new Set() }
  const resources = new StreamResources(page.node.Resources(), context)
  const walked = walk(scope, contentOf(page.node.lookup(PDFName.of('Contents')), context), resources, IDENTITY, 0)
  const annotations = planAnnotations(page, scope, resources, removed)
  const own = page.node.get(PDFName.of('Resources'))
  if (resources.changed && (own === undefined || shared(own))) fallback('shared-object', msg('redaction.file.pageSharesResourcesWithOtherPages'))
  return {
    counts,
    touched: scope.touchedGlyphs,
    outlined: scope.outlined,
    apply(): PDFRef[] {
      const bars = paintBars ? barContent(areas) : ''
      const after = [annotations.draws, bars].filter(Boolean).join('\n')
      if (walked.changed || after) {
        const text = after ? `q\n${walked.text}\n${'Q\n'.repeat(walked.depth + 1)}${after}\n` : walked.text
        page.node.set(PDFName.of('Contents'), context.register(context.flateStream(bytesOf(text))))
      }
      const own = resources.result()
      if (resources.changed && own) page.node.set(PDFName.of('Resources'), own)
      stripStructure(page.doc, page.ref, scope.marked)
      return annotations.apply()
    },
  }
}

/** How often each object is referenced in the file; a direct object is never shared. */
function sharedTest(doc: PDFDocument): PageScope['shared'] {
  let counts: Map<PDFRef, number> | undefined
  return ref => {
    if (!(ref instanceof PDFRef)) return false
    if (!counts) {
      counts = new Map()
      const seen = new Set<PDFObject>(), stack: PDFObject[] = [...doc.context.enumerateIndirectObjects().map(([, o]) => o), ...Object.values(doc.context.trailerInfo).filter((v): v is PDFObject => !!v)]
      while (stack.length) {
        const value = stack.pop()!
        if (value instanceof PDFRef) { counts.set(value, (counts.get(value) ?? 0) + 1); continue }
        if (seen.has(value)) continue
        seen.add(value)
        if (value instanceof PDFDict) stack.push(...value.values())
        else if (value instanceof PDFArray) stack.push(...value.asArray())
        else if (value instanceof PDFStream) stack.push(value.dict)
      }
    }
    return (counts.get(ref) ?? 0) > 1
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
  if (doc.isEncrypted) throw new MessageError(msg('redaction.file.encryptedFilesUnlockedBeforeRedacting'))
  const form = doc.catalog.lookup(PDFName.of('AcroForm'))
  // XFA keeps field values outside the pages, where no area reaches them.
  if (form instanceof PDFDict && form.has(PDFName.of('XFA'))) throw new MessageError(msg('redaction.file.xfaFormsCannotRedacted'))
  const pages = doc.getPages()
  for (const area of areas) {
    if (!Number.isInteger(area.pageIndex) || area.pageIndex < 0 || area.pageIndex >= pages.length || ![area.x, area.y, area.width, area.height].every(Number.isFinite) || area.width <= 0 || area.height <= 0)
      throw new MessageError(msg('redaction.file.redactionAreaDoesNotFitAny'))
  }
  const fonts = new RemovalFonts(), plans: PagePlan[] = [], removed = new Set<PDFRef>(), shared = sharedTest(doc), copies = new CopyBook()
  const done = new Map<RemovalArea, RemovalArea>()
  let precise = 0
  for (const index of [...new Set(areas.map(a => a.pageIndex))].sort((a, b) => a - b)) {
    const page = pages[index], pageId = options.pageIds?.[index] ?? String(index)
    const frame = [page.node, toBox(page.getMediaBox()), toBox(page.getCropBox()), page.getRotation().angle] as const
    const visible = shownFrame(frame[1], frame[2])
    const boxesOf = (list: readonly RemovalArea[]): AreaBox[] => list.map(a => ({ box: userBox(a, ...frame), fill: a.fill, ...(a.margin ? { wide: userBox(pixelArea(a), ...frame) } : {}) }))
    const own = areas.filter(a => a.pageIndex === index)
    let boxes = boxesOf(own), letters: AreaBox[] | undefined
    try {
      let plan = planPage(page, visible, boxes, fonts, options.paintBars ?? true, shared, copies, removed)
      const fitted = fitAreas(own, plan.touched, displayToUser(...frame))
      if (fitted.some((area, n) => area !== own[n])) {
        copies.discard()
        // By hand only the letters are told apart by the shorter area; the bar, shapes, images and annotations keep the whole.
        letters = boxesOf(fitted)
        boxes = letters.map((box, n) => own[n].byHand ? boxes[n] : box)
        plan = planPage(page, visible, boxes, fonts, options.paintBars ?? true, shared, copies, removed, letters)
        own.forEach((area, n) => { const { x, y, width, height } = area; done.set(area, area.byHand && fitted[n] !== area ? { ...fitted[n], asked: { x, y, width, height } } : fitted[n]) })
      }
      // Shapes may show the word instead of the text over them (outlines, a scan's hidden text): where one could be part of a
      // letter, or the text is hidden, an area cut short of the next line reaches its full margin.
      const { touched, counts, outlined } = plan, allHidden = (n: number) => counts.paths > 0 && touched.some(g => g.area === n) && touched.every(g => g.area !== n || g.hidden)
      const overShapes = (n: number) => !!boxes[n].wide && (outlined.has(n) || allHidden(n))
      if (boxes.some((_, n) => overShapes(n))) {
        copies.discard()
        const full = (list: readonly AreaBox[]) => list.map((area, n) => overShapes(n) ? { box: boxes[n].wide!, fill: area.fill } : area)
        plan = planPage(page, visible, full(boxes), fonts, options.paintBars ?? true, shared, copies, removed, letters && full(letters))
      }
      for (const ref of plan.apply()) removed.add(ref)
      copies.commit()
      plans.push({ kind: 'precise', pageId, removed: plan.counts })
      precise++
    } catch (error) {
      copies.discard()
      plans.push({ kind: 'raster', pageId, reason: error instanceof Fallback ? error.reason : 'unknown-operator' })
    }
  }
  const vanish = vanishing(doc, copies), redacted = areas.map(area => done.get(area) ?? area)
  if (!precise) return { bytes, plans, areas: redacted, vanish }
  fonts.describe()
  copies.redirect(doc)
  scrubReferences(doc, removed, stripObjects)
  // An embedded page thumbnail shows the page as it was.
  for (const page of pages) page.node.delete(PDFName.of('Thumb'))
  dropUnreachable(doc)
  return { bytes: new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false })), plans, areas: redacted, vanish }
}
