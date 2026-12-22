import { neutralPropertyNames } from './propertyNames'
import { sanitizeRedactedSource } from './redactionSafety'
import { detachOmittedPages } from './omittedPages'
import { thinOmittedResources } from './omittedResources'
import type { FormValues } from '../forms'
import { hasUsableFields, withoutXfa } from './xfa'
import { applyFormValues, carriesXfa, updateFormAppearances } from './acroForm'
import { PDFDocument, PDFName, PDFNumber, PDFObjectCopier, PDFPage, PDFPageLeaf, PDFRef, StandardFonts, degrees } from 'pdf-lib'
import { copyOutlines, copyTags, directLinkTargets, keepsTagOrder, pageOrigin } from './preserveStructure'
import { carryLayers, prepareLayers } from './optionalContent'
import { carryPageLabels } from './sourcePageLabels'
import { transplantRevisions } from './revisedContent'
import { cloneOverlay, createId, type Overlay } from '../model'
import { exportPdf } from './exportPdf'
import { pageSize, XFA_UNSUPPORTED, type DocumentPage, type PageSource } from '../pages'
import { importImage } from '../images/importImage'
import { initialImageGeometry } from '../images/geometry'
import { retainPageWidgets, namespaceFormResources, mergeAcroForm } from './preserveForms'
import { assertFileBudget, assertPageBudget } from './documentBudget'
import { writeOcrLayers } from '../ocr/ocrLayer'
import { MessageError, msg } from '../../i18n'

export async function inspectPages(
  bytes: Uint8Array,
  name: string,
  sourceId = 'original',
): Promise<DocumentPage[]> {
  const doc = await PDFDocument.load(bytes)
  assertPageBudget(doc.getPageCount())
  const hasXfa = carriesXfa(doc)
  if (hasXfa && sourceId !== 'original')
    throw new MessageError(XFA_UNSUPPORTED)
  const hasForms = !hasXfa && doc.getForm().getFields().length > 0
  return doc.getPages().map((page, index) => {
    const media = page.getMediaBox(),
      crop = page.getCropBox()
    const x = Math.max(media.x, crop.x),
      y = Math.max(media.y, crop.y)
    const right = Math.min(media.x + media.width, crop.x + crop.width),
      top = Math.min(media.y + media.height, crop.y + crop.height)
    const box = right > x && top > y ? { x, y, width: right - x, height: top - y } : media
    const raw = page.node.get(PDFName.of('UserUnit'))
    const unit = raw instanceof PDFNumber && raw.asNumber() > 0 ? raw.asNumber() : 1
    const rotation = ((page.getRotation().angle % 360) + 360) % 360
    if (![0, 90, 180, 270].includes(rotation)) throw new MessageError(msg('pages.rotationUnsupported'))
    return {
      id: createId(),
      hasForms,
      ...(hasXfa ? { hasXfa: true } : {}),
      name: `${name} · ${index + 1}`,
      sourceId,
      sourceIndex: index,
      box,
      unit,
      rotation,
    }
  })
}

/** True when an export keeps the original page tree, and so its document-level
 * structures (forms, metadata, outlines, tags). Corrected text counts as the original's
 * page: its content is put back into the original (`transplantRevisions`). */
export async function keepsPageTree(original: Uint8Array, pages: DocumentPage[], secure: boolean): Promise<boolean> {
  if (secure || !pages.every((page, index) => pageOrigin(page) === 'original' && page.sourceIndex === index)) return false
  const initial = await inspectPages(original, 'original')
  return initial.length === pages.length && initial.every((page, index) =>
    JSON.stringify(page.box) === JSON.stringify(pages[index].box) &&
    page.unit === pages[index].unit &&
    page.rotation === pages[index].rotation)
}

const sourceBytes = (id: string, original: Uint8Array, sources: PageSource[]) => (id === 'original' ? original : sources.find(source => source.id === id)?.bytes)

/** The corrected pages among `pages` whose content goes back into source `id`. */
function revisionsInto(id: string, pages: readonly DocumentPage[], sources: PageSource[]) {
  return pages.filter(page => page.revisionOf === id && page.sourceId !== id).map(page => {
    const bytes = sources.find(source => source.id === page.sourceId)?.bytes
    if (!bytes) throw new MessageError(msg('pages.sourceMissing'))
    return { index: page.sourceIndex, bytes }
  })
}

/**
 * Which document a page is copied from. A corrected page comes from its origin, with the
 * corrected content put back in, so forms and fields stay one. Only when the same origin page
 * is also wanted in another state (an uncorrected copy, another correction) does the
 * correction stay its own document.
 */
function loadedFrom(pages: readonly DocumentPage[], original: Uint8Array, sources: PageSource[]) {
  const states = new Map<string, Set<string>>()
  for (const page of pages) {
    const key = `${pageOrigin(page)}\u0000${page.sourceIndex}`
    states.set(key, (states.get(key) ?? new Set()).add(page.sourceId))
  }
  return (page: DocumentPage) => {
    const origin = pageOrigin(page)
    if (origin === page.sourceId || !sourceBytes(origin, original, sources)) return page.sourceId
    return states.get(`${origin}\u0000${page.sourceIndex}`)!.size === 1 ? origin : page.sourceId
  }
}

/** Whether a rebuilt document can keep its tags: all pages of one source, complete and in order. */
export async function tagsSurvive(original: Uint8Array, sources: PageSource[], pages: DocumentPage[], secure: boolean): Promise<boolean> {
  if (secure || !pages.length) return false
  const bytes = sourceBytes(pageOrigin(pages[0]), original, sources)
  if (!bytes) return false
  return keepsTagOrder(pages, (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount())
}

export interface ComposeOptions {
  formValues?: FormValues
  /** Leaves out everything that could carry removed content. */
  secure?: boolean
  keptTree?: boolean
  /** Secure only: the original objects that must not stay; without it, all of the pages left out. */
  drop?: ReadonlySet<PDFRef>
  /** The pages as they were before some became images: those keep their page labels through these. */
  labelPages?: readonly DocumentPage[]
}

/** Base content only. Overlays remain editable and are applied by exportPdf afterwards. */
export async function composePages(
  original: Uint8Array,
  sources: PageSource[],
  pages: DocumentPage[],
  { formValues = {}, secure = pages.some(page => page.redacted), keptTree, drop, labelPages = pages }: ComposeOptions = {},
): Promise<Uint8Array> {
  return writeOcrLayers(await composeBase(original, sources, pages, formValues, secure, keptTree, labelPages, drop), pages)
}

async function composeBase(
  original: Uint8Array,
  sources: PageSource[],
  pages: DocumentPage[],
  formValues: FormValues,
  secure: boolean,
  keptTree: boolean | undefined,
  labelPages: readonly DocumentPage[],
  drop?: ReadonlySet<PDFRef>,
): Promise<Uint8Array> {
  if (!pages.length) throw new MessageError(msg('pages.atLeastOnePage'))
  // An ordinary overlay edit must not rebuild the page tree: preserve forms,
  // metadata, outlines and other document-level structures when no page changed.
  if (keptTree ?? await keepsPageTree(original, pages, secure)) {
    const revised = revisionsInto('original', pages, sources)
    if (!Object.keys(formValues).length && !revised.length) return original.slice()
    const doc = await PDFDocument.load(original, { updateMetadata: false })
    if (carriesXfa(doc)) throw new MessageError(XFA_UNSUPPORTED)
    await transplantRevisions(doc, revised)
    if (applyFormValues(doc, 'original', formValues)) { await updateFormAppearances(doc); return doc.save({ updateFieldAppearances: false }) }
    return revised.length ? doc.save({ updateFieldAppearances: false }) : original.slice()
  }

  const output = await PDFDocument.create({ updateMetadata: false })
  const loaded = new Map<string, { doc: PDFDocument; copier: PDFObjectCopier }>()
  const outputRefs: PDFRef[] = []
  const base = loadedFrom(pages, original, sources)
  for (const page of pages) {
    const id = base(page)
    let source = loaded.get(id)
    if (!source) {
      const bytes = sourceBytes(id, original, sources)
      if (!bytes) throw new MessageError(msg('pages.sourceMissing'))
      const doc = await PDFDocument.load(bytes)
      if (carriesXfa(doc))
        throw new MessageError(msg('pages.xfaUnsupportedKept'))
      await transplantRevisions(doc, revisionsInto(id, pages.filter(p => base(p) === id), sources))
      // Values belong to the source a page stems from, so a correction of its text keeps them.
      if (applyFormValues(doc, pageOrigin(pages.find(p => base(p) === id)!), formValues)) await updateFormAppearances(doc)
      const indices = new Set(pages.filter(p => base(p) === id).map(p => p.sourceIndex))
      // A redacted export carries no links (sanitizeRedactedSource).
      if (!secure) directLinkTargets(doc, indices)
      detachOmittedPages(doc, indices, retainPageWidgets(doc, indices))
      if (secure) {
        // A page of this file that stands here as a redacted image was not deleted: its original has to go whole.
        const deleted = !drop && !pages.some(p => p.redacted && base(p) !== id) ? pages.filter(p => base(p) === id && !p.revisionOf) : []
        sanitizeRedactedSource(doc, indices, id === 'original' ? drop : undefined, new Map(deleted.map(({ sourceIndex, box }) => [sourceIndex, { x0: box.x, y0: box.y, x1: box.x + box.width, y1: box.y + box.height }])))
        neutralPropertyNames(doc, indices)
      }
      else thinOmittedResources(doc, indices)
      prepareLayers(doc, secure)
      namespaceFormResources(doc, `Source${loaded.size}`)
      source = { doc, copier: PDFObjectCopier.for(doc.context, output.context) }
      loaded.set(id, source)
    }
    const sourcePage = source.doc.getPage(page.sourceIndex)
    // A corrected page kept as its own file: its thumbnail would still show the old text. Gone before
    // copying, so the copier does not carry the image along (Codex council 5).
    if (page.revisionOf) sourcePage.node.delete(PDFName.of('Thumb'))
    const ref = source.copier.copy(sourcePage.ref)
    const copied = PDFPage.of(output.context.lookup(ref) as PDFPageLeaf, ref, output)
    copied.setRotation(degrees(page.rotation))
    copied.setCropBox(page.box.x, page.box.y, page.box.width, page.box.height)
    copied.node.set(PDFName.of('UserUnit'), PDFNumber.of(page.unit))
    output.addPage(copied)
    outputRefs.push(ref as PDFRef)
  }
  // Stable names: preserve original field names even when attachments move before them.
  for (const id of ['original', ...sources.map(s => s.id)]) {
    const source = loaded.get(id)
    if (source) mergeAcroForm(source.doc, output, source.copier)
  }
  const originDoc = originDocuments(original, sources, loaded)
  carryPageLabels(await Promise.all(labelPages.map(async page => {
    const doc = await originDoc(pageOrigin(page)) ?? await originDoc(page.sourceId)
    return doc && { doc, index: page.sourceIndex }
  })), output, secure)
  carryLayers([...loaded.values()], output, secure)
  // A redacted export carries no navigation: it could name what was blacked out.
  if (!secure) await carryStructure(originDoc, pages, output, outputRefs, loaded)
  return output.save({ updateFieldAppearances: false })
}
type LoadedSources = ReadonlyMap<string, { doc: PDFDocument; copier: PDFObjectCopier }>
/** Documents by source id. A fully corrected or rasterized document is not loaded for its page content, so it is read here. */
function originDocuments(original: Uint8Array, sources: PageSource[], loaded: LoadedSources) {
  const read = new Map<string, Promise<PDFDocument> | undefined>()
  return async (id: string): Promise<PDFDocument | undefined> => {
    const known = loaded.get(id)?.doc
    if (known) return known
    if (!read.has(id)) { const bytes = sourceBytes(id, original, sources); read.set(id, bytes && PDFDocument.load(bytes, { updateMetadata: false })) }
    return read.get(id)
  }
}
async function carryStructure(
  originDoc: (id: string) => Promise<PDFDocument | undefined>,
  pages: DocumentPage[],
  output: PDFDocument,
  outputRefs: PDFRef[],
  loaded: LoadedSources,
) {
  const origins = new Map<string, { doc: PDFDocument; pages: Map<PDFRef, PDFRef> }>()
  for (const [index, page] of pages.entries()) {
    const id = pageOrigin(page)
    let origin = origins.get(id)
    if (!origin) {
      const doc = await originDoc(id)
      if (!doc) continue
      origin = { doc, pages: new Map() }
      origins.set(id, origin)
    }
    const ref = origin.doc.getPage(page.sourceIndex).ref
    if (!origin.pages.has(ref)) origin.pages.set(ref, outputRefs[index])
  }
  copyOutlines([...origins.values()], output)
  const [origin] = origins.values()
  if (origins.size === 1 && keepsTagOrder(pages, origin.doc.getPageCount())) {
    const copier = loaded.get(pageOrigin(pages[0]))?.copier ?? PDFObjectCopier.for(origin.doc.context, output.context)
    copyTags(origin.doc, output, copier, origin.pages)
  }
}

/** A white sheet; the actual image is an editable overlay, not baked into the PDF. */
export async function imagePageBytes(size: { width: number; height: number }): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([size.width, size.height])
  return doc.save()
}
export async function textPageBytes(text: string, size = { width: 595.28, height: 841.89 }): Promise<Uint8Array> {
  if (!text.trim()) throw new MessageError(msg('pages.textMissing'))
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica)
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width < 36 || size.height < 36)
    throw new MessageError(msg('pages.badPageSize'))
  const margin = Math.min(50, size.width / 6, size.height / 6)
  let page = doc.addPage([size.width, size.height]),
    y = size.height - margin - 2
  const line = (value: string) => {
    if (y < margin) {
      page = doc.addPage([size.width, size.height])
      y = size.height - margin - 2
    }
    page.drawText(value, { x: margin, y, size: 12, font })
    y -= 17
  }
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    let current = ''
    for (const char of raw) {
      let safe = char
      try {
        font.encodeText(char)
      } catch {
        safe = '?'
      }
      if (font.widthOfTextAtSize(current + safe, 12) > size.width - 2 * margin) {
        line(current)
        current = ''
      }
      current += safe
    }
    line(current)
  }
  return doc.save()
}
export async function importPageFile(file: File, size = { width: 595.28, height: 841.89 }) {
  assertFileBudget(file.size)
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf')
    return preparePages(new Uint8Array(await file.arrayBuffer()), file.name)
  const image = await importImage(file)
  const imported = await preparePages(await imagePageBytes(size), file.name)
  const overlay: Overlay = { kind: 'image', id: createId(), pageId: imported.pages[0].id, ...image,
    ...initialImageGeometry(image.pixelWidth, image.pixelHeight, size, { x: size.width / 2, y: size.height / 2 }) }
  return { ...imported, overlays: [overlay] }
}
export async function preparePages(input: Uint8Array, name: string) {
  // Its pages go into another document: the form cannot keep its XFA there, its ordinary fields it can.
  const bytes = await hasUsableFields(input) ? await withoutXfa(input) : input
  const id = createId(),
    pages = await inspectPages(bytes, name, id)
  if (!pages.length) throw new MessageError(msg('pages.fileNoPages'))
  return { pages, source: { id, bytes: bytes.slice().buffer as ArrayBuffer }, overlays: [] as Overlay[] }
}
export { pageSize }

/** Chosen pages in document order, with their overlays. */
export function selectPages(pages: DocumentPage[], overlays: Overlay[], pageId: string | readonly string[]) {
  const ids = new Set(typeof pageId === 'string' ? [pageId] : pageId), available = new Set(pages.map(page => page.id))
  if (!ids.size || [...ids].some(id => !available.has(id)))
    throw new MessageError(msg('pages.chooseExtract'))
  const chosen = pages.filter(page => ids.has(page.id))
  return { pages: chosen, overlays: overlays.filter(overlay => ids.has(overlay.pageId)).map(cloneOverlay) }
}

export async function exportPageDocument(
  original: Uint8Array,
  sources: PageSource[],
  pages: DocumentPage[],
  overlays: Overlay[],
  { pageId, ...options }: ComposeOptions & { pageId?: string | readonly string[] } = {},
) {
  if (pageId !== undefined) {
    const chosen = selectPages(pages, overlays, pageId)
    const secure = options.secure ?? pages.some(page => page.redacted)
    return exportPdf(await composePages(original, sources, chosen.pages, { formValues: options.formValues, secure }), chosen.overlays, chosen.pages.map(page => page.id))
  }
  return exportPdf(await composePages(original, sources, pages, options), overlays, pages.map(page => page.id))
}
