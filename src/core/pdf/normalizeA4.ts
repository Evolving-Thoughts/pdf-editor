import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, PDFHexString,
  clip, concatTransformationMatrix, endPath, popGraphicsState, pushGraphicsState, rectangle,
} from 'pdf-lib'
import { a4Size, pageSize, XFA_UNSUPPORTED, type DocumentPage, type PageRedaction } from '../pages'
import { reframeArea } from '../sourceText/pageBounds'
import { cloneOverlay, isComment, isShape, isStroke, isTextbox } from '../model'
import { capturePageClip } from '../overlayClipping'
import { clipAnnotation } from './clipAnnotation'
import { carriesXfa } from './acroForm'
import { MessageError } from '../../i18n'
import { composePages, preparePages } from './pageOperations'
import { isSecure, type DocumentSnapshot } from './documentOutput'

/** Normalize a derived source, never the user's original bytes or live state. */
export async function normalizeA4({ original, state }: DocumentSnapshot) {
  const pages = state.pages ?? [], overlays = state.overlays
  if (pages.some(page => page.hasXfa)) throw new MessageError(XFA_UNSUPPORTED)
  const bytes = await composePages(original, state.pageSources ?? [], pages, { formValues: state.formValues, secure: isSecure(state) })
  const doc = await PDFDocument.load(bytes)
  if (carriesXfa(doc))
    throw new MessageError(XFA_UNSUPPORTED)
  const factors = new Map<PDFDict, number>()
  const mapped = overlays.map(cloneOverlay)
  const placed: { factor: number; dx: number; dy: number }[] = []
  for (let index = 0; index < pages.length; index++) {
    const page = doc.getPage(index), plan = pages[index], size = pageSize(plan), target = a4Size(size)
    const factor = Math.min(target.width / size.width, target.height / size.height)
    const dx = (target.width - size.width * factor) / 2, dy = (target.height - size.height * factor) / 2
    placed.push({ factor, dx, dy })
    const rotated = plan.rotation % 180 !== 0
    const width = rotated ? target.height : target.width, height = rotated ? target.width : target.height
    const pdfScale = factor * plan.unit
    const x = (width - plan.box.width * pdfScale) / 2 - plan.box.x * pdfScale
    const y = (height - plan.box.height * pdfScale) / 2 - plan.box.y * pdfScale
    // Clip BEFORE enlarging MediaBox: old cropped content must not reappear in margins.
    page.node.normalize()
    const start = doc.context.register(doc.context.contentStream([
      pushGraphicsState(), concatTransformationMatrix(pdfScale, 0, 0, pdfScale, x, y),
      rectangle(plan.box.x, plan.box.y, plan.box.width, plan.box.height), clip(), endPath(),
    ]))
    const end = doc.context.register(doc.context.contentStream([popGraphicsState()]))
    page.node.wrapContentStreams(start, end)
    const annots = page.node.Annots()
    if (annots) for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i)
      if (!(annot instanceof PDFDict)) continue
      clipAnnotation(doc, annot, plan.box)
      factors.set(annot, pdfScale)
      // Rect, quad points, ink, lines and vertices use source-page coordinates.
      for (const key of ['Rect', 'QuadPoints', 'L', 'Vertices', 'CL']) transformArray(annot.lookup(PDFName.of(key)), pdfScale, x, y)
      const ink = annot.lookup(PDFName.of('InkList'))
      if (ink instanceof PDFArray) for (let j = 0; j < ink.size(); j++) transformArray(ink.lookup(j), pdfScale, x, y)
    }
    page.setMediaBox(0, 0, width, height)
    page.setCropBox(0, 0, width, height)
    page.setBleedBox(0, 0, width, height); page.setTrimBox(0, 0, width, height); page.setArtBox(0, 0, width, height)
    page.node.set(PDFName.of('UserUnit'), PDFNumber.of(1))
    for (const overlay of mapped.filter(o => o.pageId === plan.id)) {
      capturePageClip(overlay, size)
      if (isStroke(overlay)) {
        overlay.points = overlay.points.map(p => ({ x: p.x * factor + dx, y: p.y * factor + dy }))
        overlay.width *= factor
        overlay.clips = overlay.clips?.map(polygon => polygon.map(p => ({ x: p.x * factor + dx, y: p.y * factor + dy })))
      } else {
        overlay.x = overlay.x * factor + dx; overlay.y = overlay.y * factor + dy
        if (isComment(overlay)) continue
        if (isTextbox(overlay)) overlay.fontSize *= factor
        else { overlay.width *= factor; overlay.height *= factor; if (isShape(overlay)) overlay.strokeWidth *= factor }
      }
    }
  }
  // Existing appearance streams scale with Rect. Future field edits need matching DA sizes.
  for (const field of doc.getForm().getFields()) {
    const scales = field.acroField.getWidgets().map(w => factors.get(w.dict)).filter((x): x is number => x !== undefined)
    if (!scales.length) continue
    const appearance = field.acroField.getDefaultAppearance() ?? doc.getForm().acroForm.dict.lookup(PDFName.of('DA'))
    const text = typeof appearance === 'string' ? appearance : appearance instanceof PDFString || appearance instanceof PDFHexString ? appearance.decodeText() : undefined
    if (text) field.acroField.setDefaultAppearance(text.replace(/([\d.+-]+)\s+Tf\b/g, (_, value) => `${scales.every(s => Math.abs(s - scales[0]) < 1e-8) ? Number(value) * scales[0] : 0} Tf`))
  }
  const prepared = await preparePages(await doc.save({ updateFieldAppearances: false }), 'A4')
  return {
    ...prepared,
    pages: prepared.pages.map((p, i) => ({
      ...p, id: pages[i].id, name: pages[i].name, redacted: pages[i].redacted, burned: pages[i].burned, cut: pages[i].cut,
      ...(pages[i].redaction ? { redaction: onA4(pages[i].redaction!, pages[i], p, placed[i]) } : {}),
    })),
    overlays: mapped,
  }
}
/** The applied areas where the page now shows them: first in the frame the page had before A4, then scaled and centred like the overlays. */
function onA4(redaction: PageRedaction, before: DocumentPage, after: DocumentPage, { factor, dx, dy }: { factor: number; dx: number; dy: number }): PageRedaction {
  const areas = redaction.areas.map(area => {
    const shown = reframeArea(area, redaction.frame, before)
    return { ...shown, x: shown.x * factor + dx, y: shown.y * factor + dy, width: shown.width * factor, height: shown.height * factor }
  })
  return { ...redaction, areas, frame: { box: after.box, unit: after.unit, rotation: after.rotation } }
}
function transformArray(value: unknown, factor: number, x: number, y: number) {
  if (!(value instanceof PDFArray)) return
  for (let i = 0; i + 1 < value.size(); i += 2) {
    const a = value.lookup(i), b = value.lookup(i + 1)
    if (a instanceof PDFNumber && b instanceof PDFNumber) {
      value.set(i, PDFNumber.of(a.asNumber() * factor + x)); value.set(i + 1, PDFNumber.of(b.asNumber() * factor + y))
    }
  }
}
