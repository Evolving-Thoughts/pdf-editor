// A subset of a document's pages (extract, delete) must not take the other pages along. pdf-lib copies whatever an object
// refers to, so a link to a left-out page would carry that page, its content and its images into the output (Codex review 2).
import { PDFArray, PDFDict, PDFName, PDFPageLeaf, PDFPageTree, PDFRef, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { MessageError, msg } from '../../i18n'

const key = PDFName.of
/** Keys that only point somewhere: dropping one leaves the object whole. */
const POINTERS = new Set(['/P', '/IRT', '/Popup'])

/**
 * Before the pages at `indices` are copied out of `doc`: destinations, link actions and back references to any other page
 * (and to the annotations on it) are removed, and article beads go. Whatever still reaches a left-out page refuses the
 * whole operation rather than carrying that page along. `dropped`: form widgets and fields of the left-out pages already
 * taken out of their /Annots (`retainPageWidgets`); a reference to one counts like one to an annotation there.
 */
export function detachOmittedPages(doc: PDFDocument, indices: ReadonlySet<number>, dropped: ReadonlySet<PDFObject> = new Set()): void {
  const pages = doc.getPages()
  if (pages.every((_, index) => indices.has(index))) return
  const context = doc.context
  const kept = new Set<PDFDict>(), omitted = new Set<PDFDict>()
  pages.forEach((page, index) => { if (indices.has(index)) kept.add(page.node) })
  pages.forEach(page => { if (!kept.has(page.node)) omitted.add(page.node) })
  const annotsOf = (node: PDFDict) => (node instanceof PDFPageLeaf ? node.Annots()?.asArray() ?? [] : []).map(item => context.lookup(item))
  const keptAnnots = new Set([...kept].flatMap(annotsOf))
  const omittedAnnots = new Set([...[...omitted].flatMap(annotsOf), ...dropped].filter(annot => !keptAnnots.has(annot)))
  const resolve = (value: PDFObject | undefined) => (value instanceof PDFRef ? context.lookup(value) : value)
  const leftOut = (value: PDFObject | undefined) => {
    const object = resolve(value)
    return object !== undefined && (omitted.has(object as PDFDict) || omittedAnnots.has(object))
  }
  /** A destination or a go-to action whose target is a left-out page. */
  const leadsAway = (value: PDFObject | undefined, depth = 0): boolean => {
    const object = resolve(value)
    if (object instanceof PDFArray) return leftOut(object.get(0))
    if (object instanceof PDFDict && !(object instanceof PDFStream) && depth < 4) {
      const kind = object.get(key('S'))?.toString()
      if (kind === '/GoTo') return leadsAway(object.get(key('D')), depth + 1)
    }
    return false
  }
  const refuse = () => new MessageError(msg('pages.omittedReached'))
  const seen = new Set<PDFObject>()
  const visit = (value: PDFObject | undefined) => {
    const object = resolve(value)
    if (object === undefined || seen.has(object)) return
    if (leftOut(object) || object instanceof PDFPageTree) throw refuse()
    seen.add(object)
    if (object instanceof PDFArray) {
      for (let index = object.size() - 1; index >= 0; index--) {
        const item = object.get(index)
        // A chain of actions (/Next) or a list of annotations may hold one that leads away: only that one goes.
        // A left-out page anywhere else is reached below and refuses.
        if (leadsAway(item) || omittedAnnots.has(resolve(item)!)) object.remove(index)
      }
      for (const item of object.asArray()) visit(item)
      return
    }
    const dict = object instanceof PDFStream ? object.dict : object instanceof PDFDict ? object : undefined
    if (!dict) return
    if (dict.get(key('Type'))?.toString() === '/Catalog') throw refuse()
    // Article beads chain through the pages of a thread; the rebuilt file carries no threads.
    if (object instanceof PDFPageLeaf) dict.delete(key('B'))
    for (const [name, entry] of dict.entries()) {
      const label = name.toString()
      if (object instanceof PDFPageLeaf && label === '/Parent') continue
      if (leadsAway(entry) || (POINTERS.has(label) && leftOut(entry)) || (label === '/Parent' && omittedAnnots.has(resolve(entry)!))) {
        dict.delete(name)
        continue
      }
      visit(entry)
    }
  }
  for (const node of kept) visit(node)
  const form = resolve(doc.catalog.get(key('AcroForm')))
  if (form instanceof PDFDict) for (const name of ['Fields', 'CO', 'DR']) visit(form.get(key(name)))
}
