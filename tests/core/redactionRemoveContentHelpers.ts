// Test helpers for T26.3: paths of a page in device space, image samples, and the
// checks "nothing in the area, everything else unchanged" for paths, fills and pixels.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { JpegImage } from 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs'
import { contentTokens, type ContentToken } from '../../src/core/sourceText/contentTokens'
import { decodeStream, latin1 } from '../../src/core/redaction/streams'
import type { VerifyArea } from '../../src/core/redaction/verify'

type M = [number, number, number, number, number, number]
type P = [number, number]
const mul = (m: M, n: M): M => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]
const ap = (m: M, x: number, y: number): P => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

export interface Painted { op: string; subpaths: P[][]; boxes: { x0: number; y0: number; x1: number; y1: number }[] }
export interface Op { op: string; operands: ContentToken[] }

export async function pageContent(bytes: Uint8Array, pageIndex = 0) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), page = doc.getPage(pageIndex), contents = page.node.lookup(PDFName.of('Contents'))
  const streams = contents instanceof PDFArray ? contents.asArray().map(r => doc.context.lookup(r) as PDFRawStream) : [contents as PDFRawStream]
  return { doc, page, text: streams.map(s => latin1(decodeStream(s).bytes)).join('\n') }
}
export async function operators(bytes: Uint8Array, pageIndex = 0): Promise<Op[]> {
  const { text } = await pageContent(bytes, pageIndex), out: Op[] = []
  let operands: ContentToken[] = []
  for (const t of contentTokens(text, 0, { length: 64 << 20, tokens: 1 << 24 })) {
    if (t.kind === 'operator') { out.push({ op: t.raw, operands }); operands = [] } else operands.push(t)
  }
  return out
}

/** Every painted path of the page content (no forms), curves sampled finely, in device space. */
export async function paintedPaths(bytes: Uint8Array, pageIndex = 0): Promise<Painted[]> {
  const out: Painted[] = [], stack: M[] = []
  let ctm: M = [1, 0, 0, 1, 0, 0], path: P[][] = [], boxes: Painted['boxes'] = []
  for (const { op, operands } of await operators(bytes, pageIndex)) {
    const n = operands.map(o => Number(o.raw)), sub = () => path[path.length - 1]
    switch (op) {
      case 'q': stack.push(ctm); break
      case 'Q': ctm = stack.pop()!; break
      case 'cm': ctm = mul(n as M, ctm); break
      case 'm': path.push([ap(ctm, n[0], n[1])]); break
      case 'l': sub().push(ap(ctm, n[0], n[1])); break
      case 'c': case 'v': case 'y': {
        const s = sub(), p0 = s[s.length - 1]
        const [p1, p2, p3] = op === 'c' ? [ap(ctm, n[0], n[1]), ap(ctm, n[2], n[3]), ap(ctm, n[4], n[5])] : op === 'v' ? [p0, ap(ctm, n[0], n[1]), ap(ctm, n[2], n[3])] : [ap(ctm, n[0], n[1]), ap(ctm, n[2], n[3]), ap(ctm, n[2], n[3])]
        for (let k = 1; k <= 400; k++) {
          const t = k / 400, u = 1 - t
          s.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]])
        }
        break
      }
      case 'h': { const s = sub(); if (s) s.push(s[0]); break }
      case 're': {
        const c = [ap(ctm, n[0], n[1]), ap(ctm, n[0] + n[2], n[1]), ap(ctm, n[0] + n[2], n[1] + n[3]), ap(ctm, n[0], n[1] + n[3])]
        path.push([...c, c[0]])
        break
      }
      case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': {
        for (const s of path) { const xs = s.map(p => p[0]), ys = s.map(p => p[1]); boxes.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }) }
        if (op !== 'n') out.push({ op, subpaths: path, boxes })
        path = []; boxes = []
        break
      }
    }
  }
  return out
}

const box = (a: VerifyArea) => ({ x0: a.x, y0: a.y, x1: a.x + a.width, y1: a.y + a.height })
const distBox = (p: P, b: { x0: number; y0: number; x1: number; y1: number }) => Math.hypot(Math.max(b.x0 - p[0], 0, p[0] - b.x1), Math.max(b.y0 - p[1], 0, p[1] - b.y1))
const distSeg = (p: P, a: P, b: P) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy
  const t = len < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
/** Points along every stroked segment, at most `step` apart. */
function samples(paths: Painted[], step = 0.5): P[] {
  const out: P[] = []
  for (const p of paths) for (const s of p.subpaths) {
    out.push(s[0])
    for (let k = 1; k < s.length; k++) {
      const a = s[k - 1], b = s[k], count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
      for (let i = 1; i <= count; i++) out.push([a[0] + (b[0] - a[0]) * i / count, a[1] + (b[1] - a[1]) * i / count])
    }
  }
  return out
}
const near = (p: P, paths: Painted[], tolerance: number) => paths.some(x => x.subpaths.some(s => s.length === 1 ? Math.hypot(p[0] - s[0][0], p[1] - s[0][1]) <= tolerance : s.some((q, k) => k > 0 && distSeg(p, s[k - 1], q) <= tolerance)))

/**
 * Strokes: nothing of the new centre lines lies in an area (0.01 pt inside counts),
 * every original point farther than `tolerance` from the areas is still drawn
 * within `tolerance`, and nothing new was drawn. Returns the problems found.
 */
export function compareStrokes(before: Painted[], after: Painted[], areas: VerifyArea[], tolerance = 0.05): string[] {
  const problems: string[] = [], boxes = areas.map(box)
  for (const p of samples(after, 0.05)) if (boxes.some(b => p[0] > b.x0 + 0.01 && p[0] < b.x1 - 0.01 && p[1] > b.y0 + 0.01 && p[1] < b.y1 - 0.01)) { problems.push(`im Bereich: ${p.map(v => v.toFixed(3))}`); break }
  for (const p of samples(before)) if (boxes.every(b => distBox(p, b) > tolerance) && !near(p, after, tolerance)) { problems.push(`fehlt: ${p.map(v => v.toFixed(3))}`); break }
  for (const p of samples(after)) if (!near(p, before, tolerance)) { problems.push(`neu: ${p.map(v => v.toFixed(3))}`); break }
  return problems
}

/** Fills: on a 0.5 pt grid, a point outside the areas (by `tolerance`) is filled after iff before; in an area nothing is filled. */
export function compareFills(before: Painted[], after: Painted[], areas: VerifyArea[], tolerance = 0.05): string[] {
  const problems: string[] = [], boxes = areas.map(box)
  const filled = (paths: Painted[], p: P) => paths.some(x => x.op !== 'S' && x.op !== 's' && x.boxes.some(b => p[0] > b.x0 && p[0] < b.x1 && p[1] > b.y0 && p[1] < b.y1))
  const all = [...before, ...after].filter(x => x.op !== 'S' && x.op !== 's').flatMap(x => x.boxes)
  if (!all.length) return ['keine Flächen']
  const x0 = Math.min(...all.map(b => b.x0)), x1 = Math.max(...all.map(b => b.x1)), y0 = Math.min(...all.map(b => b.y0)), y1 = Math.max(...all.map(b => b.y1))
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let y = y0 + 0.25; y < y1; y += 0.5) {
    const p: P = [x, y], inArea = boxes.some(b => p[0] > b.x0 && p[0] < b.x1 && p[1] > b.y0 && p[1] < b.y1)
    if (inArea) { if (filled(after, p)) { problems.push(`im Bereich gefüllt: ${x}, ${y}`); return problems } continue }
    if (boxes.some(b => distBox(p, b) <= tolerance)) continue
    if (filled(before, p) !== filled(after, p)) { problems.push(`${filled(before, p) ? 'fehlt' : 'neu'}: ${x}, ${y}`); return problems }
  }
  return problems
}

export interface Samples { width: number; height: number; channels: number; bpc: number; data: Uint8Array; dict: PDFDict; filter?: string }
/** The image XObjects the page content draws, in drawing order, decoded to raw samples (DCT once, with pdf.js). */
export async function drawnImages(bytes: Uint8Array, pageIndex = 0): Promise<Samples[]> {
  const { doc, page } = await pageContent(bytes, pageIndex), out: Samples[] = []
  const xobjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  for (const { op, operands } of await operators(bytes, pageIndex)) {
    if (op !== 'Do') continue
    const image = xobjects.lookup(PDFName.of(operands[0].raw.slice(1)))
    if (image instanceof PDFRawStream) out.push(imageSamples(image, doc))
  }
  return out
}
export function imageSamples(image: PDFRawStream, doc: PDFDocument): Samples {
  const d = image.dict, num = (key: string) => Number(d.lookup(PDFName.of(key))?.toString())
  const space = d.lookup(PDFName.of('ColorSpace')), name = space instanceof PDFName ? space.decodeText() : space instanceof PDFArray ? (doc.context.lookup(space.get(0)) as PDFName).decodeText() : 'Mask'
  const channels = name === 'DeviceRGB' ? 3 : name === 'DeviceCMYK' ? 4 : 1
  const filter = d.lookup(PDFName.of('Filter'))?.toString().replace('/', '')
  if (filter === 'DCTDecode') {
    const jpeg = new JpegImage()
    jpeg.parse(image.contents)
    return { width: jpeg.width, height: jpeg.height, channels: jpeg.numComponents, bpc: 8, data: Uint8Array.from(jpeg.getData({ width: jpeg.width, height: jpeg.height, forceRGB: false, isSourcePDF: true })), dict: d, filter }
  }
  return { width: num('Width'), height: num('Height'), channels, bpc: d.has(PDFName.of('ImageMask')) ? 1 : num('BitsPerComponent'), data: decodeStream(image).bytes, dict: d, filter }
}

/**
 * Pixels (8-bit images) whose square stays `margin` away from every area must be
 * byte-equal; returns the count of changed pixels far away and of changed pixels at all.
 */
export function comparePixels(before: Samples, after: Samples, placement: { x: number; y: number; width: number; height: number }, areas: VerifyArea[], margin = 0.5) {
  let far = 0, changed = 0
  const { width: w, height: h, channels: n } = before
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x0 = placement.x + i * placement.width / w, x1 = placement.x + (i + 1) * placement.width / w
    const y1 = placement.y + placement.height - j * placement.height / h, y0 = placement.y + placement.height - (j + 1) * placement.height / h
    let same = true
    for (let k = 0; k < n; k++) if (before.data[(j * w + i) * n + k] !== after.data[(j * w + i) * n + k]) same = false
    if (same) continue
    changed++
    if (areas.every(a => x1 < a.x - margin || x0 > a.x + a.width + margin || y1 < a.y - margin || y0 > a.y + a.height + margin)) far++
  }
  return { far, changed }
}
