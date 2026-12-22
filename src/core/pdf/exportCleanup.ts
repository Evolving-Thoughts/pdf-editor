// Core module: two clean-ups the person chooses in the export (T39.9). Both run on the finished export, before any size step,
// so every output (plain, smaller, shared, encrypted) carries them.
// - Reduce forms: what the fields show becomes fixed page content; the fields go.
// - Clean metadata: the information about the file goes (info dictionary, XMP, document ID, page-level metadata).
import {
  concatTransformationMatrix, drawObject, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFStream,
  popGraphicsState, pushGraphicsState, type PDFPage,
} from 'pdf-lib'
import { carriesXfa, updateFormAppearances } from './acroForm'
import { XFA_UNSUPPORTED } from '../pages'
import { MessageError, msg } from '../../i18n'
import { dropUnreachableObjects } from './optimizePdf'
import { scrubReferences } from '../redaction/removeAnnotations'
import { stripObjects } from '../redaction/removeStructure'

const key = PDFName.of
/** Widget flags that keep a field off the page: Hidden (2) and NoView (32). Such a field leaves no trace. */
const INVISIBLE = 2 | 32

interface ReducedForms { bytes: Uint8Array; fields: number }

/** A list of numbers, each of which may be written as an indirect object (Codex review 4). */
function numbers(doc: PDFDocument, value: unknown, length: number): number[] | null {
  const array = value instanceof PDFRef ? doc.context.lookup(value) : value
  if (!(array instanceof PDFArray) || array.size() !== length) return null
  const list = array.asArray().map(item => {
    const resolved = item instanceof PDFRef ? doc.context.lookup(item) : item
    return resolved instanceof PDFNumber ? resolved.asNumber() : NaN
  })
  return list.every(Number.isFinite) ? list : null
}

/** A visible field that cannot be drawn is never removed in silence: the export stops and says so. */
const notDrawable = () => new MessageError(msg('export.fieldNotDrawn'))

/** The widget's normal appearance as shown now: a stream, or the state its /AS names (check boxes, radio buttons). */
function shownAppearance(doc: PDFDocument, widget: PDFDict): { ref: PDFRef; stream: PDFStream } | null {
  const appearances = widget.lookupMaybe(key('AP'), PDFDict)
  let normal = appearances?.get(key('N'))
  let resolved = doc.context.lookup(normal)
  if (resolved instanceof PDFDict && !(resolved instanceof PDFStream)) {
    // The state may be written as an indirect object (Gemini review 9).
    const state = widget.lookup(key('AS'))
    if (!(state instanceof PDFName)) return null
    normal = resolved.get(state)
    resolved = doc.context.lookup(normal)
  }
  if (!(resolved instanceof PDFStream)) return null
  const ref = normal instanceof PDFRef ? normal : doc.context.register(resolved)
  return { ref, stream: resolved }
}

/** PDF 32000 12.5.5: the appearance's box, turned by its matrix, is fitted onto the widget's rectangle. */
function placement(doc: PDFDocument, stream: PDFStream, rect: number[]): number[] | null {
  const box = numbers(doc, stream.dict.get(key('BBox')), 4)
  if (!box) throw notDrawable()
  const written = stream.dict.get(key('Matrix'))
  const matrix = written === undefined ? [1, 0, 0, 1, 0, 0] : numbers(doc, written, 6)
  if (!matrix) throw notDrawable()
  const [a, b, c, d, e, f] = matrix
  const corners = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  const xs = corners.map(point => point[0]), ys = corners.map(point => point[1])
  const minX = Math.min(...xs), minY = Math.min(...ys), width = Math.max(...xs) - minX, height = Math.max(...ys) - minY
  const [x1, y1, x2, y2] = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])]
  if (width <= 0 || height <= 0) return null
  const sx = (x2 - x1) / width, sy = (y2 - y1) / height
  return [sx, 0, 0, sy, x1 - minX * sx, y1 - minY * sy]
}

/** A field on a layer stays on it: its picture shows and hides with the layer instead of becoming plain page content. */
function onLayer(doc: PDFDocument, widget: PDFDict, appearance: { ref: PDFRef; stream: PDFStream }): PDFRef {
  const layer = widget.get(key('OC'))
  if (!layer) return appearance.ref
  const box = appearance.stream.dict.get(key('BBox'))!, matrix = appearance.stream.dict.get(key('Matrix'))
  // The outer form shares the inner one's space; the matrix is applied once, by the inner form.
  const [a, b, c, d, e, f] = matrix === undefined ? [1, 0, 0, 1, 0, 0] : numbers(doc, matrix, 6)!
  const [x1, y1, x2, y2] = numbers(doc, box, 4)!
  const xs = [x1, x2].flatMap(x => [y1, y2].map(y => a * x + c * y + e)), ys = [x1, x2].flatMap(x => [y1, y2].map(y => b * x + d * y + f))
  return doc.context.register(doc.context.formXObject([drawObject('Field')], {
    BBox: doc.context.obj([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]),
    Resources: doc.context.obj({ XObject: { Field: appearance.ref } }), OC: layer,
  }))
}

function widgetsOf(doc: PDFDocument, page: PDFPage): { ref: PDFRef | undefined; dict: PDFDict }[] {
  const annots = page.node.Annots()
  if (!annots) return []
  return annots.asArray().flatMap(item => {
    const dict = doc.context.lookup(item)
    return dict instanceof PDFDict && dict.lookupMaybe(key('Subtype'), PDFName) === key('Widget') ? [{ ref: item instanceof PDFRef ? item : undefined, dict }] : []
  })
}

/** Every visible field is drawn into its page as it looks now, then all fields and the form go. */
export async function reduceForms(bytes: Uint8Array): Promise<ReducedForms> {
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false })
  // An XFA form cannot be drawn from its widgets, and deleting /AcroForm would take the XFA data with it.
  if (carriesXfa(doc)) throw new MessageError(XFA_UNSUPPORTED)
  const hasForm = doc.catalog.has(key('AcroForm'))
  const pages = doc.getPages()
  if (!hasForm && !pages.some(page => widgetsOf(doc, page).length)) return { bytes, fields: 0 }
  const fields = hasForm ? doc.getForm().getFields().length : 0
  // Fields without an appearance (or with values the export entered) get one first, the same way the export draws them.
  if (fields) await updateFormAppearances(doc, 'missing')
  // What goes: every widget and every field. A tagged file still points at them from its structure tree (Gemini review 11).
  const gone = new Set<PDFRef>(hasForm ? doc.getForm().acroForm.getAllFields().map(([, ref]) => ref) : [])
  for (const page of pages) {
    const widgets = widgetsOf(doc, page)
    if (!widgets.length) continue
    for (const { ref, dict } of widgets) {
      const flags = dict.lookupMaybe(key('F'), PDFNumber)?.asNumber() ?? 0
      const appearance = flags & INVISIBLE ? null : shownAppearance(doc, dict)
      const rect = appearance && numbers(doc, dict.get(key('Rect')), 4)
      if (appearance && !rect) throw notDrawable()
      const matrix = appearance && rect ? placement(doc, appearance.stream, rect) : null
      if (appearance && matrix) {
        const name = page.node.newXObject('Field', onLayer(doc, dict, appearance))
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...(matrix as [number, number, number, number, number, number])), drawObject(name), popGraphicsState())
      }
      if (ref) { gone.add(ref); page.node.removeAnnot(ref) }
      else {
        const annots = page.node.Annots()!
        const index = annots.asArray().indexOf(dict)
        if (index >= 0) annots.remove(index)
      }
    }
  }
  doc.catalog.delete(key('AcroForm'))
  scrubReferences(doc, gone, stripObjects)
  dropUnreachableObjects(doc)
  return { bytes: await doc.save({ updateFieldAppearances: false, addDefaultPage: false }), fields }
}

/** Removes the info dictionary (title, author, subject, keywords, creator, producer, dates), the XMP packet, the document ID and
 *  metadata hung on pages, images or fonts. What stays: page content, comments, bookmarks, attachments, form fields and the file name. */
export async function cleanMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false })
  const trailer = doc.context.trailerInfo
  trailer.Info = undefined
  trailer.ID = undefined
  for (const name of ['Metadata', 'PieceInfo']) doc.catalog.delete(key(name))
  for (const page of doc.getPages()) for (const name of ['Metadata', 'PieceInfo', 'LastModified']) page.node.delete(key(name))
  // Images, fonts and forms may carry their own XMP packet (often with author and tool): it goes too.
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFStream ? object.dict : object instanceof PDFDict ? object : null
    if (dict && dict.get(key('Type')) !== key('Metadata')) for (const name of ['Metadata', 'PieceInfo', 'LastModified']) dict.delete(key(name))
  }
  dropUnreachableObjects(doc)
  return doc.save({ updateFieldAppearances: false, addDefaultPage: false })
}
