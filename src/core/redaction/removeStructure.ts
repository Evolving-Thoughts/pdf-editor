/** Structure tree: ActualText, Alt, E and Lang of elements whose marked content was changed are deleted; tags and order stay. */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import type { MarkedTouch } from './removeContent'

const ATTRIBUTES = ['ActualText', 'Alt', 'E', 'Lang']
const keyOf = (stream: PDFRef | undefined, mcid: number) => `${stream ? stream.toString() : 'Seite'}#${mcid}`

export function stripStructure(doc: PDFDocument, page: PDFRef, marked: readonly MarkedTouch[]) {
  if (!marked.length) return
  const root = doc.catalog.lookup(PDFName.of('StructTreeRoot'))
  if (!(root instanceof PDFDict)) return
  const wanted = new Set(marked.map(m => keyOf(m.stream, m.mcid))), seen = new Set<PDFDict>()
  const strip = (chain: readonly PDFDict[]) => { for (const elem of chain) for (const key of ATTRIBUTES) elem.delete(PDFName.of(key)) }
  const visit = (value: PDFObject | undefined, chain: readonly PDFDict[], pg: PDFObject | undefined, depth: number) => {
    if (depth > 128) return
    const item = value instanceof PDFRef ? doc.context.lookup(value) : value
    if (item instanceof PDFArray) { for (const kid of item.asArray()) visit(kid, chain, pg, depth + 1); return }
    if (item instanceof PDFNumber) { if (pg === page && wanted.has(keyOf(undefined, item.asNumber()))) strip(chain); return }
    if (!(item instanceof PDFDict) || seen.has(item)) return
    const type = item.lookup(PDFName.of('Type'))?.toString()
    if (type === '/MCR') {
      const mcid = item.lookup(PDFName.of('MCID')), stm = item.get(PDFName.of('Stm')), own = item.get(PDFName.of('Pg')) ?? pg
      if (mcid instanceof PDFNumber && (stm instanceof PDFRef ? wanted.has(keyOf(stm, mcid.asNumber())) : own === page && wanted.has(keyOf(undefined, mcid.asNumber())))) strip(chain)
      return
    }
    if (type === '/OBJR') return
    seen.add(item)
    const isElem = item.has(PDFName.of('S'))
    visit(item.get(PDFName.of('K')), isElem ? [...chain, item] : chain, item.get(PDFName.of('Pg')) ?? pg, depth + 1)
  }
  visit(root.get(PDFName.of('K')), [], undefined, 0)
}

/** Object references (OBJR) to removed objects leave the tree; their elements and ancestors lose ActualText, Alt, E and Lang. */
export function stripObjects(doc: PDFDocument, removed: ReadonlySet<PDFRef>) {
  const root = doc.catalog.lookup(PDFName.of('StructTreeRoot'))
  if (!(root instanceof PDFDict)) return
  const seen = new Set<PDFDict>()
  const strip = (chain: readonly PDFDict[]) => { for (const elem of chain) for (const key of ATTRIBUTES) elem.delete(PDFName.of(key)) }
  const goneObjr = (value: PDFObject | undefined) => {
    const item = value instanceof PDFRef ? doc.context.lookup(value) : value
    if (!(item instanceof PDFDict) || item.lookup(PDFName.of('Type'))?.toString() !== '/OBJR') return false
    const obj = item.get(PDFName.of('Obj'))
    return obj instanceof PDFRef && removed.has(obj)
  }
  const visit = (value: PDFObject | undefined, chain: readonly PDFDict[], depth: number) => {
    if (depth > 128) return
    const item = value instanceof PDFRef ? doc.context.lookup(value) : value
    if (item instanceof PDFArray) { for (const kid of item.asArray()) visit(kid, chain, depth + 1); return }
    if (!(item instanceof PDFDict) || seen.has(item) || item.lookup(PDFName.of('Type'))?.toString() === '/OBJR') return
    seen.add(item)
    const own = item.has(PDFName.of('S')) ? [...chain, item] : chain
    const kids = item.get(PDFName.of('K')), list = doc.context.lookup(kids)
    if (goneObjr(kids)) { strip(own); item.delete(PDFName.of('K')) }
    else if (list instanceof PDFArray) {
      for (let i = list.size() - 1; i >= 0; i--) if (goneObjr(list.get(i))) { strip(own); list.remove(i) }
    }
    visit(item.get(PDFName.of('K')), own, depth + 1)
  }
  visit(root.get(PDFName.of('K')), [], 0)
}
