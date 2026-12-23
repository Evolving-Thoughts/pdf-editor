/**
 * Images and forms drawn in more than one place (T26.4b). A redacted copy must not
 * leave the original behind for another drawing, where a clip may hide the redacted
 * part but the file keeps it. Every drawing of a redacted object therefore ends with
 * the same, last copy (redactions of several drawings add up); the data of the originals
 * is handed on so the finished file can be checked for it (`vanishing`). A page that
 * becomes an image keeps no shared object either: the secure composition refuses then.
 */
import { PDFArray, PDFDict, PDFRawStream, PDFRef, PDFStream, type PDFDocument, type PDFObject } from 'pdf-lib'

/** Copies of drawn objects: the latest copy per original; a page's copies count only once the page is applied. */
export class CopyBook {
  private readonly latestOf = new Map<PDFRef, PDFRef>()
  private readonly rootOf = new Map<PDFRef, PDFRef>()
  /** Originals whose copy lacks something they show or say. */
  private readonly lossy = new Set<PDFRef>()
  private stagedLatest = new Map<PDFRef, PDFRef>()
  private stagedRoot = new Map<PDFRef, PDFRef>()
  private stagedLossy = new Set<PDFRef>()
  private root = (ref: PDFRef) => this.stagedRoot.get(ref) ?? this.rootOf.get(ref) ?? ref
  /** The copy a drawing of `ref` must use now (copies of the page being read included). */
  latest(ref: PDFRef): PDFRef | undefined { const root = this.root(ref); return this.stagedLatest.get(root) ?? this.latestOf.get(root) }
  /** `lost`: the copy lacks content of the original; false when only a clip frame was cut (an empty field). */
  record(source: PDFRef, copy: PDFRef, lost: boolean) { const root = this.root(source); this.stagedRoot.set(copy, root); this.stagedLatest.set(root, copy); if (lost) this.stagedLossy.add(root) }
  commit() {
    for (const [copy, root] of this.stagedRoot) this.rootOf.set(copy, root)
    for (const [root, copy] of this.stagedLatest) this.latestOf.set(root, copy)
    for (const root of this.stagedLossy) this.lossy.add(root)
    this.discard()
  }
  discard() { this.stagedLatest = new Map(); this.stagedRoot = new Map(); this.stagedLossy = new Set() }
  /**
   * Every original whose copy lacks content. The others held nothing under an area: every drawing
   * still moves to the copy, but the same bytes may stand elsewhere as an object of their own
   * (each empty field of a form has the same appearance), and that is no leftover.
   */
  originals() { return [...this.latestOf.keys()].filter(root => this.lossy.has(root)) }
  /** Points every reference to an original or an older copy at the latest copy. */
  redirect(doc: PDFDocument) {
    const target = new Map<PDFRef, PDFRef>()
    for (const [root, latest] of this.latestOf) target.set(root, latest)
    for (const [copy, root] of this.rootOf) if (copy !== this.latestOf.get(root)) target.set(copy, this.latestOf.get(root)!)
    if (target.size) pointTo(doc, target)
  }
}

/** Every reference to a key of `target` leads to its value instead. */
export function pointTo(doc: PDFDocument, target: ReadonlyMap<PDFRef, PDFRef>) {
  const seen = new Set<PDFObject>()
  const visit = (value: PDFObject) => {
    if (seen.has(value)) return
    seen.add(value)
    if (value instanceof PDFStream) visit(value.dict)
    else if (value instanceof PDFDict) for (const [key, item] of value.entries()) { const to = item instanceof PDFRef ? target.get(item) : undefined; if (to) value.set(key, to); else visit(item) }
    else if (value instanceof PDFArray) value.asArray().forEach((item, i) => { const to = item instanceof PDFRef ? target.get(item) : undefined; if (to) value.set(i, to); else visit(item) })
  }
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) if (!target.has(ref)) visit(object)
}

/** Stream data of every original that lost content to its copy: the finished file is checked for it (an original must not survive). */
export function vanishing(doc: PDFDocument, copies: CopyBook): Uint8Array[] {
  const dataOf = (ref: PDFRef | undefined) => { const object = ref && doc.context.lookup(ref); return object instanceof PDFRawStream ? object.contents : undefined }
  const same = (a: Uint8Array, b: Uint8Array | undefined) => a.length === b?.length && a.every((byte, n) => byte === b[n])
  // A black area on pixels that were black already: the copy has the very data of the original, nothing is left to hide.
  return copies.originals().flatMap(ref => { const data = dataOf(ref); return data && !same(data, dataOf(copies.latest(ref))) ? [data.slice()] : [] })
}
