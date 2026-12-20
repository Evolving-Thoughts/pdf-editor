// The straight lines a digital page draws (T39.4): strokes and thin filled bars, through the graphics state and into form
// XObjects. Curves, text and pictures are left out; what this reader cannot read gives no lines (no suggestions), never an
// error for the person. Framework-free (ADR-004).
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { latin1 } from '../sourceText/bytes'
import { streamBytes } from '../sourceText/streams'

/** 16 MB of drawing per stream is plenty for a form page. */
const STREAM_LIMIT = 16 * 1024 * 1024
/** Keys of a form XObject that say where and with what it draws, not how its bytes are stored. */
const FORM_KEYS = new Set(['/BBox', '/Resources', '/Matrix', '/FormType', '/Group', '/Name', '/LastModified', '/PieceInfo', '/StructParent', '/StructParents', '/OC', '/Ref', '/Measure', '/PtData'])
const streamText = async (stream: PDFRawStream) => latin1(await streamBytes(stream, STREAM_LIMIT, FORM_KEYS))

/** A straight piece in the page's user space (y up), with the width it is drawn with. */
export interface Segment { x0: number; y0: number; x1: number; y1: number; width: number }

type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
]
const apply = (m: Matrix, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] })
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1

/** Filled bars thinner than this (pt) are lines; anything thicker is a surface. */
const BAR = 3
const LIMITS = { length: 16 * 1024 * 1024, tokens: 2_000_000 }
const MAX_DEPTH = 4

interface Point { x: number; y: number }

async function contentOf(doc: PDFDocument, contents: PDFObject | undefined): Promise<string> {
  const value = contents && doc.context.lookup(contents)
  if (value instanceof PDFRawStream) return streamText(value)
  if (value instanceof PDFArray) {
    const parts: string[] = []
    for (let i = 0; i < value.size(); i++) { const part = value.lookup(i); if (part instanceof PDFRawStream) parts.push(await streamText(part)) }
    return parts.join('\n')
  }
  return ''
}

async function walk(doc: PDFDocument, content: string, resources: PDFDict | undefined, base: Matrix, out: Segment[], depth: number) {
  const tokens = contentTokens(content, 0, LIMITS)
  let ctm = base, lineWidth = 1
  const stack: { ctm: Matrix; lineWidth: number }[] = []
  let subpaths: Point[][] = [], current: Point[] | null = null
  let rects: { corners: Point[]; w: number; h: number }[] = []
  let boxes = new Set<Point[]>()
  const operands: ContentToken[] = []
  const num = (i: number) => Number(operands[operands.length - i]?.raw)
  const reset = () => { subpaths = []; current = null; rects = []; boxes = new Set() }
  const stroke = () => {
    const width = lineWidth * scaleOf(ctm)
    for (const path of subpaths) for (let i = 1; i < path.length; i++) out.push({ x0: path[i - 1].x, y0: path[i - 1].y, x1: path[i].x, y1: path[i].y, width })
  }
  const fill = () => {
    // A thin filled outline (a bar drawn as a path, as many form programs do) is a line along its box.
    for (const path of subpaths) {
      if (boxes.has(path) || path.length < 3) continue
      const xs = path.map(p => p.x), ys = path.map(p => p.y)
      const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...ys), top = Math.max(...ys)
      const w = right - left, h = top - bottom
      if (Math.min(w, h) > BAR || Math.max(w, h) < 4 * BAR) continue
      if (w >= h) out.push({ x0: left, y0: (top + bottom) / 2, x1: right, y1: (top + bottom) / 2, width: Math.max(h, 0.1) })
      else out.push({ x0: (left + right) / 2, y0: bottom, x1: (left + right) / 2, y1: top, width: Math.max(w, 0.1) })
    }
    for (const rect of rects) {
      const [a, b, c, d] = rect.corners, along = Math.hypot(b.x - a.x, b.y - a.y), across = Math.hypot(d.x - a.x, d.y - a.y)
      if (Math.min(along, across) > BAR) continue
      const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
      const [s, e] = along >= across ? [mid(a, d), mid(b, c)] : [mid(a, b), mid(d, c)]
      out.push({ x0: s.x, y0: s.y, x1: e.x, y1: e.y, width: Math.max(Math.min(along, across), 0.1) })
    }
  }
  for (const token of tokens) {
    if (token.kind !== 'operator') { operands.push(token); continue }
    switch (token.raw) {
      case 'q': stack.push({ ctm, lineWidth }); break
      case 'Q': ({ ctm, lineWidth } = stack.pop() ?? { ctm, lineWidth }); break
      case 'cm': ctm = multiply([num(6), num(5), num(4), num(3), num(2), num(1)], ctm); break
      case 'w': lineWidth = num(1); break
      case 'm': current = [apply(ctm, num(2), num(1))]; subpaths.push(current); break
      case 'l': if (current) current.push(apply(ctm, num(2), num(1))); break
      case 'c': case 'v': case 'y': {
        // A curve breaks the straight run; it is not a line of a form.
        const end = apply(ctm, num(2), num(1))
        current = [end]; subpaths.push(current); break
      }
      case 'h': if (current && current.length > 1) current.push(current[0]); break
      case 're': {
        const x = num(4), y = num(3), w = num(2), h = num(1)
        const corners = [apply(ctm, x, y), apply(ctm, x + w, y), apply(ctm, x + w, y + h), apply(ctm, x, y + h)]
        const outline = [...corners, corners[0]]
        subpaths.push(outline); boxes.add(outline); current = null
        rects.push({ corners, w, h }); break
      }
      case 'S': case 's': stroke(); reset(); break
      case 'f': case 'F': case 'f*': fill(); reset(); break
      case 'B': case 'B*': case 'b': case 'b*': stroke(); fill(); reset(); break
      case 'n': reset(); break
      case 'Do': {
        const name = operands.at(-1)
        if (depth >= MAX_DEPTH || name?.kind !== 'name') break
        const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict)
        const form = xobjects?.lookup(PDFName.of(name.raw.slice(1)))
        if (!(form instanceof PDFRawStream) || form.dict.lookup(PDFName.of('Subtype'))?.toString() !== '/Form') break
        const matrix = form.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)
        const m = matrix ? matrix.asArray().map(v => (doc.context.lookup(v) as PDFNumber).asNumber()) as Matrix : IDENTITY
        const own = form.dict.lookupMaybe(PDFName.of('Resources'), PDFDict) ?? resources
        // A form this reader cannot open draws no lines; the rest of the page still counts.
        try { await walk(doc, await streamText(form), own, multiply(m, ctm), out, depth + 1) } catch { /* no lines from it */ }
        break
      }
    }
    operands.length = 0
  }
}

/** The straight lines of one page of `doc` (0-based), in its user space. Empty when the page cannot be read. */
export async function pageSegments(doc: PDFDocument, pageIndex: number): Promise<Segment[]> {
  const out: Segment[] = []
  try {
    const page = doc.getPage(pageIndex)
    await walk(doc, await contentOf(doc, page.node.get(PDFName.of('Contents'))), page.node.Resources(), IDENTITY, out, 0)
  } catch { return [] }
  return out
}
