/**
 * Images and forms of a page that becomes an image. Its original content has to leave the
 * file, but another page may draw the same objects (a logo at the head of every page).
 * An image may stay there only when it is proven that no area of the page touches it;
 * anything not proven has to go, and with it the original content of every page that draws it.
 */
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, PDFStream, type PDFContext, type PDFDocument, type PDFObject, type PDFPage } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { nameOf } from '../sourceText/bytes'
import { contentOf } from './removeContent'
import { compose, grow, IDENTITY, overlaps, userBox, type Box, type Matrix, type RemovalArea } from './removeGeometry'
import { unitSquare } from './removeImages'
import { CONTENT_LIMIT, decode, latin1 } from './removeStreams'

const name = (key: string) => PDFName.of(key)
const MASKS = ['SMask', 'Mask']
const MAX_DEPTH = 12
/** How near an area may come to an image that stays, in points. */
const MARGIN = 1

/** The images, forms and masks a page's resources lead to, through nested forms too. */
export function drawnObjects(resources: PDFDict | undefined, into = new Set<PDFRawStream>()): Set<PDFRawStream> {
  const objects = resources?.lookupMaybe(name('XObject'), PDFDict)
  for (const value of objects?.values() ?? []) {
    const stream = resources!.context.lookup(value)
    if (!(stream instanceof PDFRawStream) || into.has(stream)) continue
    into.add(stream)
    drawnObjects(stream.dict.lookupMaybe(name('Resources'), PDFDict), into)
    for (const key of MASKS) { const mask = stream.dict.lookup(name(key)); if (mask instanceof PDFRawStream) into.add(mask) }
  }
  return into
}

const isImage = (stream: PDFRawStream) => nameOf(stream.dict.lookup(name('Subtype'))) === 'Image'

/** The images an area touches, read from the page's drawing instructions; throws when they cannot be followed. */
function touchedImages(page: PDFPage, areas: readonly Box[]): Set<PDFRawStream> {
  const touched = new Set<PDFRawStream>(), context = page.doc.context
  const walk = (text: string, resources: PDFDict | undefined, start: Matrix, depth: number) => {
    if (depth > MAX_DEPTH) throw new Error('depth')
    const stack: Matrix[] = []
    let ctm = start, operands: ContentToken[] = []
    for (const token of contentTokens(text, 0, { length: CONTENT_LIMIT, tokens: 4_000_000 })) {
      if (token.kind !== 'operator' || ['true', 'false', 'null'].includes(token.raw)) { operands.push(token); continue }
      if (token.raw === 'q') stack.push(ctm)
      else if (token.raw === 'Q') { const last = stack.pop(); if (!last) throw new Error('Q'); ctm = last }
      else if (token.raw === 'cm') {
        const values = operands.map(t => t.kind === 'number' ? Number(t.raw) : NaN)
        if (values.length !== 6 || !values.every(Number.isFinite)) throw new Error('cm')
        ctm = compose(values as unknown as Matrix, ctm)
      } else if (token.raw === 'Do') {
        // Viewers disagree on which of several names counts.
        if (operands.length !== 1) throw new Error('Do')
        const key = operands[0]?.kind === 'name' ? operands[0].raw.slice(1).replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : undefined
        const object = key === undefined ? undefined : resources?.lookupMaybe(name('XObject'), PDFDict)?.lookup(name(key))
        if (!(object instanceof PDFRawStream)) throw new Error('Do')
        if (isImage(object)) { if (areas.some(area => overlaps(unitSquare(ctm), area))) touched.add(object) }
        else {
          const matrix = object.dict.lookup(name('Matrix')), values = matrix instanceof PDFArray ? matrix.asArray().map(v => Number(context.lookup(v)?.toString())) : IDENTITY
          if (values.length !== 6 || !values.every(Number.isFinite)) throw new Error('Matrix')
          walk(latin1(decode(object, CONTENT_LIMIT, 'content-too-large', 'unknown-operator')), object.dict.lookupMaybe(name('Resources'), PDFDict) ?? resources, compose(values as unknown as Matrix, ctm), depth + 1)
        }
      }
      operands = []
    }
  }
  walk(contentOf(page.node.lookup(name('Contents')), context), page.node.Resources(), IDENTITY, 0)
  return touched
}

/** Every object reachable from `roots`, without crossing into pages or up a field tree. */
export function reachable(context: PDFContext, roots: readonly (PDFObject | undefined)[]): Set<PDFObject> {
  const seen = new Set<PDFObject>(), stack: PDFObject[] = []
  const push = (value: PDFObject | undefined) => { const object = value instanceof PDFRef ? context.lookup(value) : value; if (object && !seen.has(object)) { seen.add(object); stack.push(object) } }
  roots.forEach(push)
  while (stack.length) {
    const object = stack.pop()!
    if (object instanceof PDFArray) object.asArray().forEach(push)
    else if (object instanceof PDFStream) push(object.dict)
    else if (object instanceof PDFDict && !['Page', 'Pages', 'Catalog'].includes(nameOf(object.lookup(name('Type'))) ?? '')) {
      // Only on an annotation do these lead elsewhere; in resources they are names like any other.
      const annotation = object.lookup(name('Rect')) instanceof PDFArray
      for (const [key, value] of object.entries()) if (!annotation || !['P', 'Parent', 'Dest', 'Popup', 'IRT'].includes(key.decodeText())) push(value)
    }
  }
  return seen
}

/** The appearances of annotations an area touches (one without a readable rectangle counts); the others draw nothing there. */
function touchedAppearances(page: PDFPage, areas: readonly Box[]): PDFObject[] {
  const annots = page.node.lookup(name('Annots'))
  if (annots === undefined) return []
  if (!(annots instanceof PDFArray)) throw new Error('Annots')
  return annots.asArray().flatMap(ref => {
    const annot = page.doc.context.lookup(ref)
    if (!(annot instanceof PDFDict)) return []
    const rect = annot.lookup(name('Rect')), r = rect instanceof PDFArray ? rect.asArray().map(v => Number(page.doc.context.lookup(v)?.toString())) : []
    if (r.length === 4 && r.every(Number.isFinite) && !areas.some(a => Math.min(r[0], r[2]) < a.x1 && Math.max(r[0], r[2]) > a.x0 && Math.min(r[1], r[3]) < a.y1 && Math.max(r[1], r[3]) > a.y0)) return []
    const look = annot.lookup(name('AP'))
    return look ? [look] : []
  })
}

/**
 * What the page draws on other ways than `Do`: patterns, soft masks, Type3 glyphs and touched annotations,
 * whose places are not followed. `borrows`: one of them has no resources of its own, so it may draw any
 * object of the page.
 */
function sideObjects(page: PDFPage, drawn: ReadonlySet<PDFRawStream>, areas: readonly Box[]): { objects: Set<PDFObject>; borrows: boolean } {
  const context = page.doc.context, looks = touchedAppearances(page, areas)
  const resources = [page.node.Resources(), ...[...drawn].map(s => s.dict.lookupMaybe(name('Resources'), PDFDict))]
  const objects = reachable(context, [...resources.flatMap(r => (r?.entries() ?? []).flatMap(([key, value]) => key === name('XObject') ? [] : [value])), ...looks])
  const bare = (value: PDFObject | undefined) => value instanceof PDFStream && !value.dict.has(name('Resources'))
  const borrows = [...objects].some(object => {
    if (object instanceof PDFStream) return (object.dict.has(name('PatternType')) || nameOf(object.dict.lookup(name('Subtype'))) === 'Form') && bare(object)
    return object instanceof PDFDict && ((object.has(name('CharProcs')) && !object.has(name('Resources'))) || bare(object.lookup(name('G'))))
  }) || looks.some(look => look instanceof PDFDict && look.values().some(value => { const v = context.lookup(value); return bare(v) || (v instanceof PDFDict && v.values().some(state => bare(context.lookup(state)))) }))
  return { objects, borrows }
}

/** The images of a page no area touches, with the masks only they use. */
function untouched(page: PDFPage, objects: ReadonlySet<PDFRawStream>, side: ReadonlySet<PDFObject>, areas: readonly Box[]): Set<PDFRawStream> {
  let touched: Set<PDFRawStream>
  try { touched = touchedImages(page, areas) } catch { return new Set() }
  const masksOf = (image: PDFRawStream) => MASKS.map(key => image.dict.lookup(name(key))).filter((m): m is PDFRawStream => m instanceof PDFRawStream)
  const owned = new Set([...objects].flatMap(masksOf))
  const proven = new Set([...objects].filter(o => isImage(o) && !owned.has(o) && !touched.has(o) && !side.has(o)))
  const unsafe = new Set([...objects].filter(o => !owned.has(o) && !proven.has(o)).flatMap(masksOf))
  for (const image of [...proven]) for (const mask of masksOf(image)) if (!unsafe.has(mask) && !touched.has(mask) && !side.has(mask)) proven.add(mask); else proven.delete(image)
  return proven
}

/**
 * The original images and forms that must not stay in the file when these pages become images.
 * A page without an area gives up its original for another page's sake and hides nothing of its own.
 */
export function originalsToDrop(doc: PDFDocument, imagePages: readonly number[], areas: readonly RemovalArea[]): Set<PDFRef> {
  const drop = new Set<PDFRef>(), box = (r: { x: number; y: number; width: number; height: number }): Box => ({ x0: r.x, y0: r.y, x1: r.x + r.width, y1: r.y + r.height })
  for (const index of imagePages) {
    const own = areas.filter(area => area.pageIndex === index)
    if (!own.length) continue
    const page = doc.getPage(index), boxes = own.map(area => grow(userBox(area, page.node, box(page.getMediaBox()), box(page.getCropBox()), page.getRotation().angle), MARGIN))
    const objects = drawnObjects(page.node.Resources()), side = sideObjects(page, objects, boxes)
    const kept = side.borrows ? new Set<PDFRawStream>() : untouched(page, objects, side.objects, boxes)
    const reached = [...side.objects].filter((o): o is PDFRawStream => o instanceof PDFRawStream && ['Image', 'Form'].includes(nameOf(o.dict.lookup(name('Subtype'))) ?? ''))
    for (const object of [...objects, ...reached]) { const ref = doc.context.getObjectRef(object); if (ref && !kept.has(object)) drop.add(ref) }
  }
  return drop
}
