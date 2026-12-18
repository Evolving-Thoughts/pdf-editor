import type { FallbackReason } from './redaction/removePlan'
import type { Command } from './commands'
import { assignEditorState, cloneOverlay, copyEditorState, isComment, isField, isStroke, isTextbox, type Overlay, type EditorState } from './model'
import { assertPageBudget, assertSourceBudget } from './pdf/documentBudget'
import { renumberLabels } from './labelNumbers'
import { MessageError, msg } from '../i18n'

/** 20 mm: a crop must leave this much paper in both directions. */
export const MIN_CROP_SIZE = 20 * 72 / 25.4
export const XFA_UNSUPPORTED = msg('pages.xfaUnsupported')

export const A4_WIDTH = 210 * 72 / 25.4
export const A4_HEIGHT = 297 * 72 / 25.4

/** Source coordinates are the original PDF's user space. Rotation is clockwise. */
export interface DocumentPage {
  id: string
  name: string
  sourceId: string
  sourceIndex: number
  box: { x: number; y: number; width: number; height: number }
  unit: number
  rotation: number
  cropped?: boolean
  /** Pre-crop source box keeps the management preview at a stable physical scale. */
  previewBox?: DocumentPage['box']
  /** Redacted: what lay under the areas is removed from the page (precisely, or as an image of the masked page); the original source remains only in local drafts/history. */
  redacted?: boolean
  /** Redacted pages only: how they were redacted and where; absent on pages redacted before T26.4 (as images). */
  redaction?: PageRedaction
  /** Redacted pages only: how many edits became part of the page content. */
  burned?: number
  /** Redacted pages only: how many areas cut glyphs of the page text or ended inside a word or number group when they were applied; absent when that is not known (older drafts). */
  cut?: number
  /** Source contains native AcroForm fields; preserved on page operations/export. */
  hasForms?: boolean
  /** XFA is not supported by pdf-lib; refuse page edits rather than lose it. */
  hasXfa?: boolean
  /** Set by text corrections: the source this page is a revision of, for its outlines and tags. */
  revisionOf?: string
  /** Recognized words, written as invisible text whenever the page is composed. */
  ocr?: OcrSourceWord[]
}
/** One recognized word in source coordinates: baseline start, direction and height. */
export interface OcrSourceWord { text: string; x: number; y: number; dx: number; dy: number; height: number }
/** The areas in display coordinates of the page as it stood after the redaction (box, unit, rotation as in `frame`). */
export interface PageRedaction {
  as: 'precise' | 'raster'
  /** Why the page became an image; on precise pages absent. */
  reason?: FallbackReason
  areas: { x: number; y: number; width: number; height: number; fill: 'black' | 'white' }[]
  frame: { box: DocumentPage['box']; unit: number; rotation: number }
}
export interface PageSource {
  id: string
  bytes: ArrayBuffer
}
/** A redacted page's cut count as stored: a whole number, else not known (older or damaged drafts, T26.14). */
export const knownCut = (value: unknown): number | undefined => Number.isInteger(value) && (value as number) >= 0 ? value as number : undefined

/** Pages read from a stored draft: a cut count that is not a whole number becomes „not known“, never „nothing cut“; only redacted pages keep one. */
export function migratePages(pages: readonly DocumentPage[]): DocumentPage[] {
  return pages.map(page => {
    const cut = page.redacted ? knownCut(page.cut) : undefined
    if (cut === page.cut && (cut !== undefined || !('cut' in page))) return page
    const next = { ...page }
    if (cut === undefined) delete next.cut
    else next.cut = cut
    return next
  })
}

export function pageSize(page: DocumentPage) {
  const { width, height } = page.box
  return page.rotation % 180
    ? { width: height * page.unit, height: width * page.unit }
    : { width: width * page.unit, height: height * page.unit }
}
/** Cropping removes paper; it must not enlarge the remaining paper in the preview. */
export function pagePreviewSize(page: DocumentPage) {
  return pageSize(page.previewBox ? { ...page, box: page.previewBox } : page)
}
/** Match the preceding visible sheet, or the first sheet when inserting at the start. */
export function insertionPageSize(pages: DocumentPage[], index: number) {
  const reference = pages[Math.max(0, index - 1)]
  return reference ? pageSize(reference) : { width: 595.28, height: 841.89 }
}
function withPages(state: EditorState) {
  const copy = copyEditorState(state)
  return { ...copy, pages: copy.pages ?? [], pageSources: copy.pageSources ?? [] }
}
function pageCommand(
  state: EditorState,
  label: string,
  mutate: (next: EditorState & { pages: DocumentPage[] }) => void,
): Command {
  if(state.redactions?.length)throw new MessageError(msg('pages.redactionsPending'))
  if (state.pages?.some(p => p.hasXfa))
    throw new MessageError(XFA_UNSUPPORTED)
  const before = withPages(state),
    after = withPages(state)
  mutate(after)
  renumberLabels(after.overlays, after.pages)
  return { label, apply: (s) => assignEditorState(s, after), revert: (s) => assignEditorState(s, before) }
}
export function movePage(state: EditorState, id: string, index: number): Command {
  const from = state.pages?.findIndex((p) => p.id === id) ?? -1
  if (from < 0 || !Number.isInteger(index) || index < 0 || index >= state.pages!.length)
    throw new MessageError(msg('pages.badPosition'))
  return pageCommand(state, 'Move page', (next) => {
    const [page] = next.pages.splice(from, 1)
    next.pages.splice(index, 0, page)
  })
}
function selectedPageIds(state: EditorState, ids: readonly string[]) {
  const selected = new Set(ids), available = new Set(state.pages?.map(page => page.id))
  if (!selected.size || [...selected].some(id => !available.has(id)))
    throw new MessageError(msg('pages.choosePages'))
  return selected
}
export function deletePages(state: EditorState, ids: readonly string[]): Command {
  const selected = selectedPageIds(state, ids)
  return pageCommand(state, 'Delete pages', next => {
    next.pages = next.pages.filter(page => !selected.has(page.id))
    next.overlays = next.overlays.filter(overlay => !selected.has(overlay.pageId))
  })
}
export function deletePage(state: EditorState, id: string): Command {
  return deletePages(state, [id])
}
/** One undo step for all pages of a recognition run. */
export function setPageOcr(state: EditorState, words: ReadonlyMap<string, OcrSourceWord[]>): Command {
  return pageCommand(state, 'Add recognized text', next => {
    next.pages.forEach(page => {
      const recognized = words.get(page.id)
      if (recognized) page.ocr = structuredClone(recognized)
    })
  })
}
export function insertPages(
  state: EditorState,
  index: number,
  pages: DocumentPage[],
  source: PageSource,
  overlays: Overlay[] = [],
  /** The document's own file, which the state does not hold. */
  originalBytes = 0,
): Command {
  if (!Number.isInteger(index) || index < 0 || index > (state.pages?.length ?? 0) || pages.length === 0)
    throw new MessageError(msg('pages.badInsertPosition'))
  if (
    pages.some((p) => state.pages?.some((old) => old.id === p.id)) ||
    new Set(pages.map((p) => p.id)).size !== pages.length
  )
    throw new MessageError(msg('pages.duplicateId'))
  if (pages.some(p => p.hasXfa)) throw new MessageError(XFA_UNSUPPORTED)
  assertPageBudget((state.pages?.length ?? 0) + pages.length)
  if (!state.pageSources?.some(existing => existing.id === source.id))
    assertSourceBudget((state.pageSources ?? []).reduce((total, existing) => total + existing.bytes.byteLength, originalBytes), source.bytes.byteLength)
  if (overlays.some((o) => !pages.some((p) => p.id === o.pageId)))
    throw new MessageError(msg('pages.badOverlayPage'))
  return pageCommand(state, 'Insert pages', (next) => {
    next.pages.splice(index, 0, ...structuredClone(pages))
    next.overlays.push(...overlays.map(cloneOverlay))
    if (!next.pageSources?.some((s) => s.id === source.id)) next.pageSources!.push(source)
  })
}
function transformOverlay(
  overlay: Overlay,
  point: (x: number, y: number) => { x: number; y: number },
  rotation = 0,
) {
  if (isStroke(overlay)) {
    overlay.points = overlay.points.map((p) => point(p.x, p.y))
    if (overlay.clips) overlay.clips = overlay.clips.map(polygon => polygon.map(p => point(p.x, p.y)))
    return
  }
  if (isComment(overlay)) {
    Object.assign(overlay, point(overlay.x, overlay.y))
    return
  }
  if (isTextbox(overlay)) {
    Object.assign(overlay, point(overlay.x, overlay.y))
    if (rotation) overlay.rotation = ((overlay.rotation ?? 0) + rotation + 360) % 360
    return
  }
  const center = point(overlay.x + overlay.width / 2, overlay.y + overlay.height / 2)
  if (isField(overlay)) {
    // A form field stays upright on the page as seen: a quarter turn swaps its sides.
    if (rotation % 180) [overlay.width, overlay.height] = [overlay.height, overlay.width]
    overlay.x = center.x - overlay.width / 2
    overlay.y = center.y - overlay.height / 2
    return
  }
  overlay.x = center.x - overlay.width / 2
  overlay.y = center.y - overlay.height / 2
  if (rotation) overlay.rotation = ((overlay.rotation ?? 0) + rotation + 360) % 360
}
export function rotatePages(state: EditorState, ids: readonly string[], clockwise: boolean): Command {
  const selected = selectedPageIds(state, ids), delta = clockwise ? 90 : -90
  const sizes = new Map(state.pages!.map(page => [page.id, pageSize(page)]))
  return pageCommand(state, 'Rotate pages', next => {
    next.pages.forEach(page => {
      if (selected.has(page.id)) page.rotation = (page.rotation + delta + 360) % 360
    })
    next.overlays.forEach(overlay => {
      if (!selected.has(overlay.pageId)) return
      const size = sizes.get(overlay.pageId)!
      transformOverlay(overlay,
        clockwise ? (x, y) => ({ x: y, y: size.width - x }) : (x, y) => ({ x: size.height - y, y: x }),
        delta,
      )
    })
  })
}
export function rotatePage(state: EditorState, id: string, clockwise: boolean): Command {
  return rotatePages(state, [id], clockwise)
}
export interface CropMargins {
  left: number
  top: number
  right: number
  bottom: number
}
export function sourcePoint(page: DocumentPage, x: number, y: number) {
  const b = page.box,
    u = page.unit
  if (page.rotation === 90) return { x: b.x + b.width - y / u, y: b.y + x / u }
  if (page.rotation === 180) return { x: b.x + b.width - x / u, y: b.y + b.height - y / u }
  if (page.rotation === 270) return { x: b.x + y / u, y: b.y + b.height - x / u }
  return { x: b.x + x / u, y: b.y + y / u }
}
export const cropFits = (size: { width: number; height: number }, m: CropMargins) =>
  Object.values(m).every((v) => Number.isFinite(v) && v >= 0) &&
  size.width - m.left - m.right >= MIN_CROP_SIZE - 1e-6 &&
  size.height - m.top - m.bottom >= MIN_CROP_SIZE - 1e-6

/** Margins while one corner is dragged to a page point; the opposite corner stays. */
export function dragCropCorner(
  initial: CropMargins,
  size: { width: number; height: number },
  corner: string,
  point: { x: number; y: number },
): CropMargins {
  const x = Math.max(0, Math.min(size.width, point.x)),
    y = Math.max(0, Math.min(size.height, point.y)),
    next = { ...initial }
  if (corner.endsWith('l')) next.left = Math.max(0, Math.min(x, size.width - next.right - MIN_CROP_SIZE))
  else next.right = Math.max(0, Math.min(size.width - x, size.width - next.left - MIN_CROP_SIZE))
  if (corner.startsWith('t')) next.top = Math.max(0, Math.min(y, size.height - next.bottom - MIN_CROP_SIZE))
  else next.bottom = Math.max(0, Math.min(size.height - y, size.height - next.top - MIN_CROP_SIZE))
  return next
}
export function cropPage(state: EditorState, id: string, m: CropMargins): Command {
  const index = state.pages?.findIndex((p) => p.id === id) ?? -1
  if (index < 0) throw new MessageError(msg('pages.notFound'))
  const page = state.pages![index],
    size = pageSize(page)
  if (!cropFits(size, m))
    throw new MessageError(msg('pages.cropTooSmall'))
  const a = sourcePoint(page, m.left, m.bottom),
    b = sourcePoint(page, size.width - m.right, size.height - m.top)
  return pageCommand(state, 'Crop page', (next) => {
    next.pages[index].previewBox ??= { ...page.box }
    next.pages[index].cropped = true
    next.pages[index].box = {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    }
    next.overlays
      .filter((o) => o.pageId === id)
      .forEach((o) => transformOverlay(o, (x, y) => ({ x: x - m.left, y: y - m.bottom })))
  })
}

/** One reversible publication of a prepared PDF source and all mapped overlays. */
export function replacePageDocument(state: EditorState, pages: DocumentPage[], source: PageSource, overlays: Overlay[]): Command {
  return pageCommand(state, 'Set all pages to A4', next => {
    next.pages = structuredClone(pages)
    next.formValues = undefined // The replacement source already contains native values.
    next.pageSources = [source]
    next.overlays = overlays.map(cloneOverlay)
  })
}
/**
 * „Gerade rücken“ (T39.10): one page becomes its straightened picture, at its place, with its objects; one undo step.
 * Redacted pages and pages with form fields (of the file or placed here) stay as they are: the picture would lose the fields,
 * and a redacted page is not redrawn. Recognized text of the page goes, because it no longer lies where the words are.
 */
export function straightenPage(
  state: EditorState,
  id: string,
  made: { page: DocumentPage; source: PageSource },
  { pageHasFields, originalBytes = 0 }: { pageHasFields: boolean; originalBytes?: number },
): Command {
  const index = state.pages?.findIndex(p => p.id === id) ?? -1
  if (index < 0) throw new MessageError(msg('pages.notFound'))
  const old = state.pages![index]
  if (old.redacted) throw new MessageError(msg('scan.redactedPage'))
  // Fields placed here count like those of the file: they sit on the printed lines, which the new picture moves (Gemini review 4).
  if (pageHasFields || state.overlays.some(o => o.pageId === id && isField(o))) throw new MessageError(msg('scan.formPage'))
  assertSourceBudget((state.pageSources ?? []).reduce((total, existing) => total + existing.bytes.byteLength, originalBytes), made.source.bytes.byteLength)
  // A sheet found in a photo keeps its proportions: the page may get another height. Objects keep their place on the page
  // relative to its size, instead of staying at their old distance from the bottom edge (Gemini review 7).
  const before = pageSize(old), after = pageSize(made.page)
  const sx = after.width / before.width, sy = after.height / before.height
  return pageCommand(state, 'Straighten page', next => {
    next.pages[index] = { ...structuredClone(made.page), id, name: old.name }
    next.pageSources!.push(made.source)
    if (sx === 1 && sy === 1) return
    for (const overlay of next.overlays.filter(o => o.pageId === id)) {
      transformOverlay(overlay, (x, y) => ({ x: x * sx, y: y * sy }))
      // Pictures and shapes keep their size and proportions; one near an edge stays whole on the page.
      if (isStroke(overlay) || isComment(overlay) || isTextbox(overlay)) continue
      overlay.x = Math.max(0, Math.min(after.width - overlay.width, overlay.x))
      overlay.y = Math.max(0, Math.min(after.height - overlay.height, overlay.y))
    }
  })
}
export function a4Size(size: { width: number; height: number }) {
  return size.width > size.height ? { width: A4_HEIGHT, height: A4_WIDTH } : { width: A4_WIDTH, height: A4_HEIGHT }
}
/** One scale for the entire page set, not a separate fit-to-height per selection. */
export function commonPreviewScale(sizes: { width: number; height: number }[], available: { width: number; height: number }) {
  return Math.min(1, Math.max(1, available.width - 48) / Math.max(1, ...sizes.map(s => s.width)),
    Math.max(1, available.height - 60) / Math.max(1, ...sizes.map(s => s.height)))
}
