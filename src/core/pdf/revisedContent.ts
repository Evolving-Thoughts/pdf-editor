// Puts the content of a text correction back into the document it came from (T38).
// A correction („Text ändern“) only rewrites a page's content streams and resources;
// everything else of its document (form, fields and their values, outlines, tags)
// stays the origin's. So the export takes the origin and swaps in the page content,
// instead of building the corrected page from a second copy of the whole document.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObjectCopier, PDFRawStream, PDFRef, PDFStream, type PDFContext, type PDFObject } from 'pdf-lib'

const n = PDFName.of
/** Objects compared at most per resource entry; beyond that the entry is copied. */
const SAME_BUDGET = 20_000

/** One corrected page: its index in the origin and the correction's bytes (a whole copy of the origin with that page changed). */
export interface RevisedPage { index: number; bytes: ArrayBuffer | Uint8Array }

/**
 * Swaps the corrected pages' content into `doc` (their origin), before anything else changes it.
 * Resources the correction left as they were stay shared; what it added (a lent font) is copied.
 * The replaced content streams and the page's thumbnail are removed when nothing else uses them,
 * so the old text does not travel along unseen in the file.
 */
export async function transplantRevisions(doc: PDFDocument, revisions: readonly RevisedPage[]): Promise<void> {
  const known = doc.context.largestObjectNumber
  for (const { index, bytes } of revisions) {
    const revised = await PDFDocument.load(bytes, { updateMetadata: false })
    const from = revised.getPage(index), to = doc.getPage(index)
    const copier = PDFObjectCopier.for(revised.context, doc.context)
    const oldContents = contentRefs(doc.context, to.node.get(n('Contents')))
    const newContents = from.node.get(n('Contents'))
    const fresh = new Set(contentRefs(revised.context, newContents).map(String))
    if (newContents) to.node.set(n('Contents'), copier.copy(newContents))
    else to.node.delete(n('Contents'))
    const resources = mergedResources(revised.context, doc.context, from.node.Resources(), to.node.Resources(), copier, known, fresh)
    if (resources) to.node.set(n('Resources'), resources)
    // An embedded thumbnail still shows the old text (Gemini review 12); its image goes too unless another page shows it.
    const thumb = to.node.get(n('Thumb'))
    to.node.delete(n('Thumb'))
    dropUnused(doc.context, thumb instanceof PDFRef ? [...oldContents, thumb] : oldContents)
  }
}

/** The refs a /Contents entry stands for: the stream refs, and the array's own ref. */
function contentRefs(context: PDFContext, value: PDFObject | undefined): PDFRef[] {
  if (!value) return []
  const own = value instanceof PDFRef ? [value] : []
  const resolved = value instanceof PDFRef ? context.lookup(value) : value
  if (resolved instanceof PDFArray) return [...own, ...resolved.asArray().filter((v): v is PDFRef => v instanceof PDFRef)]
  return own
}

/**
 * The corrected page's resources in the origin. Null when they are the origin's already.
 * An entry is shared when the origin holds the same object under the same number (written
 * before this export touched it, never one of the new content streams); else it is copied.
 */
function mergedResources(from: PDFContext, to: PDFContext, revised: PDFDict | undefined, current: PDFDict | undefined, copier: PDFObjectCopier, known: number, fresh: ReadonlySet<string>): PDFDict | null {
  if (!revised) return null
  const same = sameness(from, to, known, fresh)
  if (current && same(revised, current)) return null
  const out = to.obj({}) as PDFDict
  for (const [key, value] of revised.entries()) {
    const category = from.lookup(value), existing = current?.get(key)
    if (existing !== undefined && same(value, existing)) { out.set(key, existing); continue }
    if (!(category instanceof PDFDict)) { out.set(key, copier.copy(value)); continue }
    const next = to.obj({}) as PDFDict
    for (const [name, entry] of category.entries())
      next.set(name, entry instanceof PDFRef && entry.objectNumber <= known && same(entry, entry) ? entry : copier.copy(entry))
    out.set(key, next)
  }
  return out
}

/** Whether an object of the correction equals one of the origin, deeply; refs only match under the same number. */
function sameness(from: PDFContext, to: PDFContext, known: number, fresh: ReadonlySet<string>) {
  return (a: PDFObject, b: PDFObject): boolean => {
    let budget = SAME_BUDGET
    const seen = new Set<string>()
    const equal = (x: PDFObject | undefined, y: PDFObject | undefined): boolean => {
      if (--budget < 0 || x === undefined || y === undefined) return false
      if (x instanceof PDFRef || y instanceof PDFRef) {
        if (!(x instanceof PDFRef && y instanceof PDFRef) || x.objectNumber !== y.objectNumber || x.generationNumber !== y.generationNumber) return false
        if (x.objectNumber > known || fresh.has(String(x))) return false
        const key = String(x)
        if (seen.has(key)) return true
        seen.add(key)
        return equal(from.lookup(x), to.lookup(y))
      }
      if (x instanceof PDFStream || y instanceof PDFStream) {
        if (!(x instanceof PDFRawStream && y instanceof PDFRawStream) || !equal(x.dict, y.dict)) return false
        const p = x.getContents(), q = y.getContents()
        return p.length === q.length && p.every((v, i) => v === q[i])
      }
      if (x instanceof PDFDict || y instanceof PDFDict) {
        if (!(x instanceof PDFDict && y instanceof PDFDict)) return false
        const xs = x.entries(), ys = y.keys()
        return xs.length === ys.length && xs.every(([k, v]) => equal(v, y.get(k)))
      }
      if (x instanceof PDFArray || y instanceof PDFArray) {
        if (!(x instanceof PDFArray && y instanceof PDFArray) || x.size() !== y.size()) return false
        return x.asArray().every((v, i) => equal(v, y.get(i)))
      }
      return x.constructor === y.constructor && x.toString() === y.toString()
    }
    return equal(a, b)
  }
}

/**
 * Removes the replaced content objects that the document no longer reaches. Reachability runs
 * from the trailer (catalog with every page, info) through every reference, so a /Contents array
 * or stream another page still shows stays, with everything it refers to.
 */
function dropUnused(context: PDFContext, refs: readonly PDFRef[]) {
  if (!refs.length) return
  const reached = new Set<string>(), stack: PDFObject[] = []
  const roots = [context.trailerInfo.Root, context.trailerInfo.Info, context.trailerInfo.Encrypt]
  for (const root of roots) if (root) stack.push(root)
  while (stack.length) {
    const value = stack.pop()!
    if (value instanceof PDFRef) {
      const key = String(value)
      if (reached.has(key)) continue
      reached.add(key)
      const target = context.lookup(value)
      if (target) stack.push(target)
    } else if (value instanceof PDFDict) for (const [, v] of value.entries()) stack.push(v)
    else if (value instanceof PDFArray) stack.push(...value.asArray())
    else if (value instanceof PDFStream) stack.push(value.dict)
  }
  for (const ref of refs) if (!reached.has(String(ref))) context.delete(ref)
}
