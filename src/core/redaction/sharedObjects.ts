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
import { compose, grow, IDENTITY, inverse, map, overlaps, pixelArea, userBox, type Box, type Matrix, type Point, type RemovalArea } from './removeGeometry'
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
export function imagesUnder(page: PDFPage, areas: readonly Box[]): Set<PDFRawStream> {
  const touched = new Set<PDFRawStream>()
  eachImage(page, (image, ctm) => { if (areas.some(area => overlaps(unitSquare(ctm), area))) touched.add(image) })
  return touched
}

const around = (points: readonly Point[], by = 0): Box => ({ x0: Math.min(...points.map(p => p[0])) - by, y0: Math.min(...points.map(p => p[1])) - by, x1: Math.max(...points.map(p => p[0])) + by, y1: Math.max(...points.map(p => p[1])) + by })
const meet = (a: Box, b: Box) => !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1)

/**
 * The images the page shows in full, without a mask: inside `frame`, with no clip, layer or transparency that could hide a part
 * and nothing but text drawn over them later.
 */
export function imagesInFull(page: PDFPage, frame: Box): Set<PDFRawStream> {
  let shown: { image: PDFRawStream; box: Box }[] = []
  try {
    const cover = (box: Box | undefined) => { shown = box ? shown.filter(({ box: own }) => !meet(own, box)) : [] }
    eachImage(page, (image, ctm, plain) => {
      const box = around(unitSquare(ctm))
      cover(box)
      if (plain && inverse(ctm) && box.x0 >= frame.x0 && box.x1 <= frame.x1 && box.y0 >= frame.y0 && box.y1 <= frame.y1 && !MASKS.some(key => image.dict.has(name(key)))) shown.push({ image, box })
    }, cover)
    return new Set(shown.filter(({ box }) => !touchedAppearances(page, [box]).length).map(({ image }) => image))
  } catch { return new Set() }
}

const PAINTS = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's'])
const PATHS = new Set(['m', 'l', 'c', 'v', 'y', 're'])

/** Calls `visit` for every image the page draws; `plain`: directly on the page, before anything was set that may hide a part of it.
 *  `cover`: for what else is painted but text, with the box around it; undefined where that is not known. */
function eachImage(page: PDFPage, visit: (image: PDFRawStream, ctm: Matrix, plain: boolean) => void, cover?: (box: Box | undefined) => void): void {
  const context = page.doc.context
  const walk = (text: string, resources: PDFDict | undefined, start: Matrix, depth: number) => {
    if (depth > MAX_DEPTH) throw new Error('depth')
    const stack: { ctm: Matrix; plain: boolean; pen: number }[] = []
    let ctm = start, plain = depth === 0, pen = 1, layers = 0, operands: ContentToken[] = [], path: Point[] = []
    for (const token of contentTokens(text, 0, { length: CONTENT_LIMIT, tokens: 4_000_000 })) {
      if (token.kind !== 'operator' || ['true', 'false', 'null'].includes(token.raw)) { operands.push(token); continue }
      if (token.raw === 'q') stack.push({ ctm, plain, pen })
      else if (token.raw === 'Q') { const last = stack.pop(); if (!last) throw new Error('Q'); ({ ctm, plain, pen } = last) }
      else if (token.raw === 'W' || token.raw === 'W*' || token.raw === 'gs' || token.raw === 'Tr') plain = false
      else if (token.raw === 'BDC') layers++
      else if (token.raw === 'w') pen = Number(operands[0]?.raw)
      else if (PATHS.has(token.raw)) {
        const values = operands.map(t => Number(t.raw))
        if (token.raw === 're') { const [x, y, w, h] = values; path.push(map(ctm, x, y), map(ctm, x + w, y), map(ctm, x, y + h), map(ctm, x + w, y + h)) }
        else for (let n = 0; n + 1 < values.length; n += 2) path.push(map(ctm, values[n], values[n + 1]))
      } else if (PAINTS.has(token.raw)) {
        const box = path.length ? around(path, /[fF]/.test(token.raw) ? 0 : pen * Math.max(Math.hypot(ctm[0], ctm[1]), Math.hypot(ctm[2], ctm[3])) * 10) : undefined
        if (path.length) cover?.(box && Object.values(box).every(Number.isFinite) ? box : undefined)
        path = []
      } else if (token.raw === 'n') path = []
      else if (token.raw === 'sh' || token.raw === 'BI' || token.raw === 'EI') cover?.(undefined)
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
        if (isImage(object)) visit(object, ctm, plain && !layers)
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

/** Whether a stream may draw an object by name; unreadable counts as yes. Names are left out (`/Document BDC`). */
function mayDraw(stream: PDFStream): boolean {
  if (!(stream instanceof PDFRawStream)) return true
  try { return latin1(decode(stream, CONTENT_LIMIT, 'content-too-large', 'unknown-operator')).replace(/\/[^\s/<>[\](){}%]+/g, ' ').includes('Do') } catch { return true }
}

/**
 * What the page draws on other ways than `Do`: patterns, soft masks, Type3 glyphs and touched annotations,
 * whose places are not followed. `drawings`: the streams among it that hold drawing instructions or pixels,
 * by the place they are used in, since files leave out `/Subtype`. `borrows`: one of them has no resources
 * of its own and draws an object by name, so that may be any object of the page.
 */
function sideObjects(page: PDFPage, drawn: ReadonlySet<PDFRawStream>, areas: readonly Box[]): { objects: Set<PDFObject>; drawings: Set<PDFRawStream>; borrows: boolean } {
  const context = page.doc.context, looks = touchedAppearances(page, areas)
  const resources = [page.node.Resources(), ...[...drawn].map(s => s.dict.lookupMaybe(name('Resources'), PDFDict))]
  const objects = reachable(context, [...resources.flatMap(r => (r?.entries() ?? []).flatMap(([key, value]) => key === name('XObject') ? [] : [value])), ...looks])
  const drawings = new Set<PDFRawStream>(), glyphs: PDFStream[] = []
  const draws = (value: PDFObject | undefined) => { const object = context.lookup(value); if (object instanceof PDFRawStream) drawings.add(object) }
  const each = (value: PDFObject | undefined, visit: (value: PDFObject) => void) => { if (value instanceof PDFDict) value.values().forEach(visit) }
  for (const object of objects) {
    if (object instanceof PDFStream) { if (['Image', 'Form'].includes(nameOf(object.dict.lookup(name('Subtype'))) ?? '') || object.dict.has(name('PatternType'))) draws(object); continue }
    if (!(object instanceof PDFDict)) continue
    each(object.lookup(name('XObject')), draws)
    const mask = object.lookup(name('SMask'))
    if (mask instanceof PDFDict) draws(mask.get(name('G')))
    if (!object.has(name('Resources'))) each(object.lookup(name('CharProcs')), value => { const glyph = context.lookup(value); if (glyph instanceof PDFStream) glyphs.push(glyph) })
  }
  for (const look of looks) each(look, value => { draws(value); each(context.lookup(value), draws) })
  const borrows = [...drawings].some(stream => !isImage(stream) && !stream.dict.has(name('Resources')) && mayDraw(stream)) || glyphs.some(mayDraw)
  return { objects, drawings, borrows }
}

/** The images of a page no area touches, with the masks only they use. */
function untouched(page: PDFPage, objects: ReadonlySet<PDFRawStream>, side: ReadonlySet<PDFObject>, areas: readonly Box[]): Set<PDFRawStream> {
  let touched: Set<PDFRawStream>
  try { touched = imagesUnder(page, areas) } catch { return new Set() }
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
    const page = doc.getPage(index), boxes = own.map(area => grow(userBox(pixelArea(area), page.node, box(page.getMediaBox()), box(page.getCropBox()), page.getRotation().angle), MARGIN))
    const objects = drawnObjects(page.node.Resources()), side = sideObjects(page, objects, boxes)
    const kept = side.borrows ? new Set<PDFRawStream>() : untouched(page, objects, side.objects, boxes)
    for (const object of [...objects, ...side.drawings]) { const ref = doc.context.getObjectRef(object); if (ref && !kept.has(object)) drop.add(ref) }
  }
  return drop
}
