/**
 * Paint counter of the verifier: walks every drawing instruction of a page (forms,
 * annotation appearances, Type3 glyph procedures, soft-mask groups) with the full
 * graphics and text state and reports anything whose box lies in an area —
 * regardless of visibility, clipping, colour or render mode. Along the way it
 * records which codes each font shows and the strings of every stream (canaries).
 */
import { PDFArray, PDFDict, PDFName, PDFRawStream, type PDFObject, type PDFPageLeaf } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { FontRegistry, nameOf, numberOf, numbers, type FontInfo } from './fonts'
import { apply, boundsOf, boxCorners, flattenCurve, hits, IDENTITY, multiply, type Box, type Matrix, type Point } from './geometry'
import { imageHits, inspectImage, type Rgb } from './images'
import { decodeStream, latin1, VerifyError } from './streams'
import type { ScopedArea, VerifyFinding, VerifyReport } from './types'
import { msg, say } from '../../i18n'

export interface StreamText { where: string; shown: string; text: string; strings: string
  /** The annotation whose appearance showed it. */
  annotation?: PDFDict }
export interface PaintContext {
  fonts: FontRegistry
  usage: Map<PDFDict, Set<number>>
  /** Type3 procedures already walked once for the fonts they use. */
  procs: Set<PDFRawStream>
  texts: StreamText[]
  findings: VerifyFinding[]
  inspected: VerifyReport['inspected']
  ops: number
}
interface PaintScope { pageIndex: number; areas: readonly ScopedArea[] }
interface State { ctm: Matrix; clip?: Box; fillPattern: boolean; strokePattern: boolean; fillSpace: string; fill?: Rgb; font?: FontInfo; size: number; Tc: number; Tw: number; Th: number; TL: number; Ts: number }

const LIMITS = { length: 64 * 1024 * 1024, tokens: 20_000_000 }
const MAX_DEPTH = 12, MAX_OPS = 50_000_000
const name = (key: string) => PDFName.of(key)
const nameToken = (t: ContentToken | undefined) => t?.kind === 'name' ? t.raw.slice(1).replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : undefined
const intersect = (a: Box | undefined, b: Box): Box => a ? { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) } : b
const DEVICE: Record<string, number> = { DeviceGray: 1, G: 1, DeviceRGB: 3, RGB: 3, DeviceCMYK: 4, CMYK: 4 }
function color(values: number[]): Rgb | undefined {
  if (values.length === 1) return [values[0], values[0], values[0]]
  if (values.length === 3) return [values[0], values[1], values[2]]
  if (values.length === 4) { const [c, m, y, k] = values; return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)] }
  return undefined
}
/** All string operands of a stream (also inside dictionaries such as /ActualText), decoded. */
function stringsOf(tokens: readonly ContentToken[], out: string[]) {
  for (const t of tokens) {
    if (t.kind === 'string' && t.bytes) {
      const b = t.bytes
      out.push(latin1(b))
      if (b[0] === 0xfe && b[1] === 0xff) { let s = ''; for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); out.push(s) }
    }
    if (t.items) stringsOf(t.items, out)
  }
}
function streamBytes(value: PDFObject | undefined, context: PDFDict['context']): Uint8Array {
  const parts = value instanceof PDFArray ? value.asArray().map(v => context.lookup(v)) : [value]
  const chunks: Uint8Array[] = []
  for (const part of parts) {
    if (!(part instanceof PDFRawStream)) throw new VerifyError(msg('redaction.content.streamMissingOrNotDataStream'))
    const decoded = decodeStream(part)
    if (decoded.imageFilter) throw new VerifyError(msg('redaction.content.streamEncodedWithImageFilter'))
    chunks.push(decoded.bytes, Uint8Array.of(10))
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

/** Interprets one content stream; returns how many findings it added. */
function paintStream(ctx: PaintContext, scope: PaintScope, bytes: Uint8Array, resources: PDFDict | undefined, ctm: Matrix, where: string, depth = 0, inherited?: State): number {
  const before = ctx.findings.length
  const unreadable = (message: string) => { ctx.findings.push({ kind: 'unreadable', where, message }) }
  if (depth > MAX_DEPTH) { unreadable('Formulare sind zu tief verschachtelt.'); return ctx.findings.length - before }
  let tokens: ContentToken[]
  try { tokens = contentTokens(latin1(bytes), 0, LIMITS) } catch (error) { unreadable(error instanceof Error ? error.message : 'Inhalt nicht lesbar.'); return ctx.findings.length - before }
  const areas = scope.areas, stack: State[] = []
  // A form XObject is painted with the graphics state in effect where it is drawn, text state included.
  let gs: State = { fillPattern: false, strokePattern: false, fillSpace: 'DeviceGray', fill: [0, 0, 0], size: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0, ...inherited, ctm }
  let tm: Matrix = IDENTITY, tlm: Matrix = IDENTITY, path: Point[][] = [], clipPending = false, compat = 0
  const shown: string[] = [], text: string[] = [], strings: string[] = []
  stringsOf(tokens, strings)
  const resource = (category: string, key: string | undefined) => { const group = resources?.lookup(name(category)); return key && group instanceof PDFDict ? group.lookup(name(key)) : undefined }
  const isPattern = (space: string | undefined) => { if (!space) return false; if (space === 'Pattern') return true; const cs = resource('ColorSpace', space); return cs instanceof PDFArray && !!resources && nameOf(resources.context.lookup(cs.get(0))) === 'Pattern' }
  const finding = (kind: 'path' | 'shading' | 'pattern' | 'inline-image') => ctx.findings.push({ kind, pageIndex: scope.pageIndex, where })
  const anyHit = (shape: readonly Point[]) => areas.some(a => hits(shape, a.box))
  const operands: ContentToken[] = []
  // TJ numbers over an area wait here until a later glyph of the same text object shows they place something.
  let owed = 0
  const settle = (placed: boolean) => { if (!placed) for (let k = 0; k < owed; k++) ctx.findings.push({ kind: 'width-residue', pageIndex: scope.pageIndex, where }); owed = 0 }
  /** Between the top of a glyph's cell in a column and its baseline, per unit font size: an em lies 0.88 above and 0.12 below it. */
  const EM_TOP = 0.88
  const shift = (value: number) => {
    if (gs.font?.vertical) {
      const dy = -value / 1000 * gs.size, half = Math.abs(gs.size * gs.Th) / 2, m = multiply(tm, gs.ctm)
      if (areas.length && Math.abs(dy) > 1e-9 && anyHit([apply(m, -half, gs.Ts), apply(m, half, gs.Ts), apply(m, half, dy + gs.Ts), apply(m, -half, dy + gs.Ts)])) owed++
      tm = multiply([1, 0, 0, 1, 0, dy], tm)
      return
    }
    const dx = -value / 1000 * gs.size * gs.Th, font = gs.font
    if (areas.length && font && Math.abs(dx) > 1e-9) {
      const yd = Math.min(font.descent, font.ascent) * gs.size + gs.Ts, ya = Math.max(font.descent, font.ascent) * gs.size + gs.Ts, m = multiply(tm, gs.ctm)
      if (anyHit([apply(m, Math.min(0, dx), yd), apply(m, Math.max(0, dx), yd), apply(m, Math.max(0, dx), ya), apply(m, Math.min(0, dx), ya)])) owed++
    }
    tm = multiply([1, 0, 0, 1, dx, 0], tm)
  }

  const show = (bytes: Uint8Array): boolean => {
    const font = gs.font
    if (!font) { unreadable('Text ohne gewählte Schrift.'); return false }
    if (font.problem) { unreadable(say(font.problem, 'de')); return false }
    let codes: { code: number; length: number }[]
    try { codes = font.split(bytes) } catch (error) { unreadable(error instanceof Error ? error.message : 'Text nicht lesbar.'); return false }
    let used = ctx.usage.get(font.dict)
    if (!used) ctx.usage.set(font.dict, used = new Set())
    shown.push(latin1(bytes))
    if (codes.length) settle(true)
    for (const { code, length } of codes) {
      used.add(code)
      const advance = font.width(code) * gs.size, tx = (advance + gs.Tc + (length === 1 && code === 32 ? gs.Tw : 0)) * gs.Th
      const x0 = Math.min(0, advance * gs.Th, tx), x1 = Math.max(0, advance * gs.Th, tx)
      const yd = Math.min(font.descent * gs.size, font.ascent * gs.size) + gs.Ts, ya = Math.max(font.descent * gs.size, font.ascent * gs.size) + gs.Ts
      const m = multiply(tm, gs.ctm), column = font.vertical?.(code)
      let shape = [apply(m, x0, yd), apply(m, x1, yd), apply(m, x1, ya), apply(m, x0, ya)]
      if (column) {
        const l = -column.vx * gs.size * gs.Th, r = (font.width(code) - column.vx) * gs.size * gs.Th, t = (EM_TOP - column.vy) * gs.size + gs.Ts, b = t + Math.min(column.w1, -1) * gs.size
        shape = [apply(m, l, b), apply(m, r, b), apply(m, r, t), apply(m, l, t)]
      }
      ctx.inspected.glyphs++
      const usedProc = font.type3?.procs.get(code)
      if (usedProc && font.type3 && !ctx.procs.has(usedProc)) {
        ctx.procs.add(usedProc)
        const glyph = multiply(font.type3.matrix, multiply([gs.size * gs.Th, 0, 0, gs.size, 0, gs.Ts], m))
        try { paintStream(ctx, { pageIndex: scope.pageIndex, areas: [] }, decodeStream(usedProc).bytes, font.type3.resources ?? resources, glyph, `${where} › Type3 ${code}`, depth + 1) } catch { unreadable('Type3-Glyphe nicht lesbar.') }
      }
      if (areas.length) {
        let hit = anyHit(shape)
        const proc = font.type3?.procs.get(code)
        if (!hit && proc && font.type3) {
          const glyph = multiply(font.type3.matrix, multiply([gs.size * gs.Th, 0, 0, gs.size, 0, gs.Ts], m))
          const inner: PaintContext = { ...ctx, findings: [] }
          try { paintStream(inner, scope, decodeStream(proc).bytes, font.type3.resources ?? resources, glyph, `${where} › Type3 ${code}`, depth + 1) } catch { inner.findings.push({ kind: 'unreadable', where, message: 'Type3-Glyphe nicht lesbar.' }) }
          ctx.ops = inner.ops
          hit = inner.findings.length > 0
        }
        if (hit) ctx.findings.push({ kind: 'glyph', pageIndex: scope.pageIndex, where, font: font.label, code })
      }
      text.push(font.unicode(code) ?? '')
      tm = multiply(column ? [1, 0, 0, 1, 0, column.w1 * gs.size + gs.Tc + (length === 1 && code === 32 ? gs.Tw : 0)] : [1, 0, 0, 1, tx, 0], tm)
    }
    return true
  }
  const paint = (op: string) => {
    const fill = ['f', 'F', 'f*', 'B', 'B*', 'b', 'b*'].includes(op), stroke = ['S', 's', 'B', 'B*', 'b', 'b*'].includes(op)
    if (op === 's' || op === 'b' || op === 'b*') { const last = path[path.length - 1]; if (last) last.push(last[0]) }
    const points = path.flat()
    // A clipping path is geometry in the file even when nothing is painted with it.
    if (points.length && (op !== 'n' || clipPending)) {
      ctx.inspected.paths++
      if (areas.length) {
        let hit = false
        for (const sub of path) {
          const pts = (fill || clipPending) && sub.length > 1 && (sub[0][0] !== sub[sub.length - 1][0] || sub[0][1] !== sub[sub.length - 1][1]) ? [...sub, sub[0]] : sub
          if (pts.length === 1) { if (stroke && anyHit(pts)) hit = true; continue }
          for (let k = 0; k + 1 < pts.length && !hit; k++) if (anyHit([pts[k], pts[k + 1]])) hit = true
          if (hit) break
        }
        if (hit) finding('path')
        if (((fill && gs.fillPattern) || (stroke && gs.strokePattern)) && anyHit(boxCorners(boundsOf(points)))) finding('pattern')
      }
    }
    if (clipPending && points.length) gs.clip = intersect(gs.clip, boundsOf(points))
    clipPending = false
    path = []
  }

  for (const token of tokens) {
    if (token.kind !== 'operator' || token.raw === 'true' || token.raw === 'false' || token.raw === 'null') { operands.push(token); continue }
    if (++ctx.ops > MAX_OPS) { unreadable('Zu viele Zeichenanweisungen für die Prüfung.'); break }
    const op = token.raw, n = operands.map(t => t.kind === 'number' ? Number(t.raw) : NaN)
    const need = (count: number) => { if (n.length < count || n.slice(-count).some(v => !Number.isFinite(v))) throw new VerifyError(msg('redaction.content.operatorHasInvalidValues', op)); return n.slice(-count) }
    const point = (x: number, y: number) => apply(gs.ctm, x, y)
    try {
      switch (op) {
        case 'q': stack.push({ ...gs }); break
        case 'Q': gs = stack.pop() ?? gs; break
        case 'cm': gs.ctm = multiply(need(6) as unknown as Matrix, gs.ctm); break
        case 'w': case 'J': case 'j': case 'M': case 'd': case 'ri': case 'i': case 'Tr': case 'd0': case 'd1': case 'BMC': case 'BDC': case 'EMC': case 'MP': case 'DP': break
        case 'ET': settle(false); break
        case 'BX': compat++; break
        case 'EX': compat = Math.max(0, compat - 1); break
        case 'gs': {
          const state = resource('ExtGState', nameToken(operands[0]))
          if (!(state instanceof PDFDict)) throw new VerifyError(msg('redaction.content.graphicsStateMissing'))
          const font = state.lookup(name('Font'))
          if (font instanceof PDFArray) { const dict = state.context.lookup(font.get(0)); if (dict instanceof PDFDict) { gs.font = ctx.fonts.get(dict); gs.size = numberOf(state.context.lookup(font.get(1))) ?? 0 } }
          const mask = state.lookup(name('SMask')), group = mask instanceof PDFDict ? mask.lookup(name('G')) : undefined
          if (group instanceof PDFRawStream) paintStream(ctx, scope, decodeStream(group).bytes, (group.dict.lookup(name('Resources')) as PDFDict | undefined) ?? resources, multiply((numbers(group.dict, 'Matrix') ?? IDENTITY) as unknown as Matrix, gs.ctm), `${where} › Maske`, depth + 1)
          break
        }
        case 'CS': case 'cs': {
          const space = nameToken(operands[0]) ?? ''
          if (op === 'CS') gs.strokePattern = isPattern(space)
          else { gs.fillPattern = isPattern(space); gs.fillSpace = space; gs.fill = DEVICE[space] ? [0, 0, 0] : undefined }
          break
        }
        case 'SC': case 'SCN': case 'sc': case 'scn': {
          if (op === 'sc' || op === 'scn') gs.fill = DEVICE[gs.fillSpace] ? color(n.filter(Number.isFinite)) : undefined
          break
        }
        case 'g': gs.fill = color(need(1)); gs.fillPattern = false; gs.fillSpace = 'DeviceGray'; break
        case 'rg': gs.fill = color(need(3)); gs.fillPattern = false; gs.fillSpace = 'DeviceRGB'; break
        case 'k': gs.fill = color(need(4)); gs.fillPattern = false; gs.fillSpace = 'DeviceCMYK'; break
        case 'G': need(1); gs.strokePattern = false; break
        case 'RG': need(3); gs.strokePattern = false; break
        case 'K': need(4); gs.strokePattern = false; break
        case 'm': { const [x, y] = need(2); path.push([point(x, y)]); break }
        case 'l': { const [x, y] = need(2), sub = path[path.length - 1]; if (sub) sub.push(point(x, y)); else path.push([point(x, y)]); break }
        case 'c': case 'v': case 'y': {
          const sub = path[path.length - 1]
          if (!sub) throw new VerifyError(msg('redaction.content.curveWithoutStartingPoint'))
          const v = need(op === 'c' ? 6 : 4), p0 = sub[sub.length - 1]
          const [p1, p2, p3] = op === 'c' ? [point(v[0], v[1]), point(v[2], v[3]), point(v[4], v[5])] : op === 'v' ? [p0, point(v[0], v[1]), point(v[2], v[3])] : [point(v[0], v[1]), point(v[2], v[3]), point(v[2], v[3])]
          sub.push(...flattenCurve(p0, p1, p2, p3).slice(1))
          break
        }
        case 'h': { const sub = path[path.length - 1]; if (sub && sub.length) sub.push(sub[0]); break }
        case 're': { const [x, y, w, h] = need(4); path.push([point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h), point(x, y)]); break }
        case 'W': case 'W*': clipPending = true; break
        case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': paint(op); break
        case 'sh': {
          const shading = resource('Shading', nameToken(operands[0]))
          if (!(shading instanceof PDFDict) && !(shading instanceof PDFRawStream)) throw new VerifyError(msg('redaction.content.shadingMissing'))
          let region = gs.clip
          const bbox = numbers(shading instanceof PDFRawStream ? shading.dict : shading, 'BBox')
          if (bbox && bbox.length === 4 && bbox.every(Number.isFinite)) region = intersect(region, boundsOf([apply(gs.ctm, bbox[0], bbox[1]), apply(gs.ctm, bbox[2], bbox[1]), apply(gs.ctm, bbox[2], bbox[3]), apply(gs.ctm, bbox[0], bbox[3])]))
          ctx.inspected.paths++
          if (areas.length && (!region || (region.x1 > region.x0 && region.y1 > region.y0 && anyHit(boxCorners(region))))) finding('shading')
          break
        }
        case 'Do': {
          const key = nameToken(operands[0]), object = resource('XObject', key)
          if (!(object instanceof PDFRawStream)) throw new VerifyError(msg('redaction.file.objectMissing', key ?? '?'))
          const subtype = nameOf(object.dict.lookup(name('Subtype')))
          if (subtype === 'Image') {
            ctx.inspected.images++
            if (areas.length) { const problem = inspectImage(object, gs.ctm, areas, gs.fill); if (problem) ctx.findings.push({ kind: 'image', pageIndex: scope.pageIndex, where: `${where} › /${key}`, ...problem }) }
          } else if (subtype === 'Form') {
            const matrix = (numbers(object.dict, 'Matrix') ?? IDENTITY) as unknown as Matrix
            const own = object.dict.lookup(name('Resources'))
            paintStream(ctx, scope, decodeStream(object).bytes, own instanceof PDFDict ? own : resources, multiply(matrix, gs.ctm), `${where} › /${key}`, depth + 1, gs)
          } else throw new VerifyError(msg('redaction.file.unsupportedObject', subtype ?? '?'))
          break
        }
        case 'BI': {
          ctx.inspected.images++
          if (areas.length && imageHits(gs.ctm, areas).length) finding('inline-image')
          break
        }
        case 'BT': settle(false); tm = tlm = IDENTITY; break
        case 'Tc': gs.Tc = need(1)[0]; break
        case 'Tw': gs.Tw = need(1)[0]; break
        case 'Tz': gs.Th = need(1)[0] / 100; break
        case 'TL': gs.TL = need(1)[0]; break
        case 'Ts': gs.Ts = need(1)[0]; break
        case 'Tf': {
          const dict = resource('Font', nameToken(operands[0]))
          if (!(dict instanceof PDFDict)) throw new VerifyError(msg('redaction.font.namedMissing', nameToken(operands[0]) ?? '?'))
          gs.font = ctx.fonts.get(dict); gs.size = need(1)[0]
          break
        }
        case 'Td': case 'TD': { settle(false); const [x, y] = need(2); if (op === 'TD') gs.TL = -y; tm = tlm = multiply([1, 0, 0, 1, x, y], tlm); break }
        case 'Tm': settle(false); tm = tlm = need(6) as unknown as Matrix; break
        case 'T*': settle(false); tm = tlm = multiply([1, 0, 0, 1, 0, -gs.TL], tlm); break
        case 'Tj': case "'": case '"': {
          if (op === '"') {
            // aw ac string ": the two numbers come before the string operand.
            const [aw, ac] = n.slice(-3, -1)
            if (n.length < 3 || !Number.isFinite(aw) || !Number.isFinite(ac)) throw new VerifyError(msg('redaction.content.operatorHasInvalidValues', '"'))
            gs.Tw = aw; gs.Tc = ac
          }
          if (op !== 'Tj') { settle(false); tm = tlm = multiply([1, 0, 0, 1, 0, -gs.TL], tlm) }
          const str = operands[operands.length - 1]
          if (str?.kind !== 'string' || !str.bytes) throw new VerifyError(msg('redaction.content.operatorWithoutText', op))
          if (!show(str.bytes)) return ctx.findings.length - before
          break
        }
        case 'TJ': {
          const array = operands[operands.length - 1]
          if (array?.kind !== 'array' || !array.items) throw new VerifyError(msg('redaction.content.tjWithoutArray'))
          for (const item of array.items) {
            if (item.kind === 'string' && item.bytes) { if (!show(item.bytes)) return ctx.findings.length - before }
            else if (item.kind === 'number') shift(Number(item.raw))
            else throw new VerifyError(msg('redaction.content.tjContainsInvalidEntry'))
          }
          break
        }
        default:
          if (!compat) throw new VerifyError(msg('redaction.content.unknownOperator', op))
      }
    } catch (error) {
      unreadable(error instanceof Error ? error.message : String(error))
      break
    }
    operands.length = 0
  }
  settle(false)
  ctx.texts.push({ where, shown: shown.join(''), text: text.join(''), strings: strings.join('\u0001') })
  return ctx.findings.length - before
}

const rectOf = (dict: PDFDict) => { const r = numbers(dict, 'Rect'); return r && r.length === 4 && r.every(Number.isFinite) ? { x0: Math.min(r[0], r[2]), y0: Math.min(r[1], r[3]), x1: Math.max(r[0], r[2]), y1: Math.max(r[1], r[3]) } : undefined }
function appearanceMatrix(form: PDFRawStream, rect: Box): Matrix {
  const bbox = numbers(form.dict, 'BBox') ?? [0, 0, 0, 0], matrix = (numbers(form.dict, 'Matrix') ?? IDENTITY) as unknown as Matrix
  const b = boundsOf([apply(matrix, bbox[0], bbox[1]), apply(matrix, bbox[2], bbox[1]), apply(matrix, bbox[2], bbox[3]), apply(matrix, bbox[0], bbox[3])])
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0, sx = bw > 1e-9 ? (rect.x1 - rect.x0) / bw : 1, sy = bh > 1e-9 ? (rect.y1 - rect.y0) / bh : 1
  return multiply(matrix, [sx, 0, 0, sy, rect.x0 - b.x0 * sx, rect.y0 - b.y0 * sy])
}
/** Page content and every annotation appearance (all states of /N, /R, /D). */
export function paintPage(ctx: PaintContext, scope: PaintScope, page: PDFPageLeaf, where: string) {
  try {
    const contents = page.lookup(name('Contents'))
    if (contents !== undefined) paintStream(ctx, scope, streamBytes(contents, page.context), page.Resources(), IDENTITY, where)
  } catch (error) {
    ctx.findings.push({ kind: 'unreadable', where, message: error instanceof Error ? error.message : String(error) })
  }
  const annots = page.lookup(name('Annots'))
  if (!(annots instanceof PDFArray)) return
  annots.asArray().forEach((ref, index) => {
    const annot = page.context.lookup(ref)
    if (!(annot instanceof PDFDict)) return
    const subtype = nameOf(annot.lookup(name('Subtype'))) ?? '?', rect = rectOf(annot), label = `${where} › Anmerkung ${index + 1} (${subtype})`
    if (subtype !== 'Popup' && rect && scope.areas.some(a => hits(boxCorners(rect), a.box))) ctx.findings.push({ kind: 'annotation', pageIndex: scope.pageIndex, subtype })
    const ap = annot.lookup(name('AP'))
    if (!(ap instanceof PDFDict) || !rect) return
    const first = ctx.texts.length
    for (const key of ['N', 'R', 'D']) {
      const value = ap.lookup(name(key))
      const forms = value instanceof PDFRawStream ? [value] : value instanceof PDFDict ? value.values().map(v => annot.context.lookup(v)).filter((v): v is PDFRawStream => v instanceof PDFRawStream) : []
      for (const form of forms) {
        try {
          const own = form.dict.lookup(name('Resources'))
          paintStream(ctx, scope, decodeStream(form).bytes, own instanceof PDFDict ? own : undefined, appearanceMatrix(form, rect), `${label} /${key}`)
        } catch (error) { ctx.findings.push({ kind: 'unreadable', where: label, message: error instanceof Error ? error.message : String(error) }) }
      }
    }
    for (let k = first; k < ctx.texts.length; k++) ctx.texts[k].annotation = annot
  })
}
