/**
 * Reader and rewriter of one content stream with the full graphics and text state.
 * Glyphs whose box touches an area are removed, whatever their render mode,
 * colour, clip or optional content; the remaining glyphs keep their place through
 * one compensation number per removed stretch. Forms are rewritten recursively
 * as copies. Anything the reader does not understand safely throws a `Fallback`.
 */
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, type PDFContext, type PDFObject } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { pixelBoxes, redactImage, unitSquare, type AreaBox } from './removeImages'
import { RemovalFonts, type RemovalFont } from './removeFonts'
import { boundsOf, grow, IDENTITY, map, meet, overlaps, pdfNumber, quad, runsOff, stretch, compose, translate, type Box, type Matrix, type Point } from './removeGeometry'
import { CORE, INK, letterShape, type TouchedGlyph } from './fitAreas'
import { cutClip, cutPath, CUT_MARGIN, fillAround, lappedPieces, pieceOutline, pointsOf, userSpace, type Dash, type Subpath } from './removePaths'
import { inlineObject } from './removeInline'
import { fallback, type RemovedCounts } from './removePlan'
import { bytesOf, CONTENT_LIMIT, decode, latin1 } from './removeStreams'
import type { CopyBook } from './removeShared'
import { msg } from '../../i18n'
import { nameOf } from '../sourceText/bytes'

/** A marked-content sequence with an MCID whose content was changed; `stream` is the form it lives in (absent: the page). */
export interface MarkedTouch { stream?: PDFRef; mcid: number }
export interface PageScope {
  context: PDFContext
  /** The part of the page that is shown. */
  frame: Box
  areas: readonly AreaBox[]; fonts: RemovalFonts; counts: RemovedCounts; marked: MarkedTouch[]
  /** The areas as far as letters go by them, in the same order: one by hand spares the lines beside it (`fitAreas`), while all else under it goes. */
  letters?: readonly AreaBox[]
  /** Collects every removed glyph with the areas it touches. */
  touchedGlyphs: TouchedGlyph[]
  /** Appearances of empty fields, which show a frame at most: losing a piece of it is no loss of content. With the field's rectangle. */
  frames?: Map<PDFRef, Box>
  /** Collects the areas (by index) with a shape that may be part of a letter in the strip they were cut short by. */
  outlined: Set<number>
  /** Redacted copies of drawn objects, across pages: a drawing of an original uses its latest copy. */
  copies: CopyBook
  /** True when an object is referenced from more than one place (a copy would leave the original reachable). */
  shared(ref: PDFObject | undefined): boolean
}
/** `uses`: the XObject and Properties names the stream draws unchanged (kept in an inheriting caller's resources); `replaced`: the names it drew and replaced (dropped there unless kept); `lost`: more went than clip frames; `content`: more than pieces of outlines; `outlines`: what those were; `shapes`: outlines painted. */
interface Walked { text: string; changed: boolean; lost: boolean; content: boolean; outlines: readonly Point[][]; shapes: number; depth: number; uses: ReadonlySet<string>; replaced: ReadonlySet<string> }
/** The graphics state a form inherits from where it is drawn (ISO 32000, 8.10.1). */
type InheritedState = Omit<GState, 'ctm'>

const MAX_DEPTH = 12
/** How far along its line a letter off the page is looked for, in points; a page is at most 14,400 wide. */
const OFF_PAGE = 20_000
/** An empty field shows a background and a border with its light and dark edges: what has more outlines may be a drawing. */
const MOST_FRAME_SHAPES = 8
/** An outline whose every side runs along one side of the field: its background or border. A stroke across it is a drawing. */
function alongEdge(outline: readonly Point[], box: Box): boolean {
  const inset = (low: number, high: number) => Math.min(4, (high - low) / 8), dx = inset(box.x0, box.x1), dy = inset(box.y0, box.y1)
  const sides = ([x, y]: Point) => [Math.abs(x - box.x0) <= dx, Math.abs(x - box.x1) <= dx, Math.abs(y - box.y0) <= dy, Math.abs(y - box.y1) <= dy]
  return outline.length > 0 && outline.every((point, n) => { const a = sides(point), b = sides(outline[(n + 1) % outline.length]); return a.some((near, side) => near && b[side]) })
}
const PATH_OPERATORS = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're', 'W', 'W*', 'S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n'])
/** Properties of a marked sequence that say what it shows; /Contents repeats the text of an artifact (a footer, a watermark). */
const ATTRIBUTES = new Set(['ActualText', 'Alt', 'E', 'Lang', 'Contents'])
const STREAM_KEYS = new Set(['Length', 'Filter', 'DecodeParms', 'DL'])
const decodeName = (raw: string) => raw.slice(1).replace(/#([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))

/**
 * A gradient along a line or between circles from a few colours. Its object stays in the file whole,
 * so a mesh, a function of the place or a table of samples that goes up and down, which can be a picture of its own, does not count.
 */
function plainGradient(shading: PDFObject | undefined): boolean {
  if (!(shading instanceof PDFDict) || !['2', '3'].includes(shading.lookup(PDFName.of('ShadingType'))?.toString() ?? '')) return false
  const plain = (value: PDFObject | undefined, stitched: boolean): boolean => {
    if (stitched && value instanceof PDFRawStream) return plainSamples(value)
    if (!(value instanceof PDFDict)) return false
    const kind = value.lookup(PDFName.of('FunctionType'))?.toString(), parts = value.lookup(PDFName.of('Functions'))
    return kind === '2' || (stitched && kind === '3' && parts instanceof PDFArray && parts.size() <= MOST_PARTS && parts.asArray().every(part => plain(value.context.lookup(part), false)))
  }
  const own = shading.lookup(PDFName.of('Function'))
  return own instanceof PDFArray ? own.size() <= 4 && own.asArray().every(part => plain(shading.context.lookup(part), true)) : plain(own, true)
}
/** The most parts a gradient may have, or turns between lighter and darker. */
const MOST_PARTS = 8
/** A table of colours along a line (as macOS writes gradients) that turns no more often than a gradient of a few parts, and holds nothing else. */
function plainSamples(table: PDFRawStream): boolean {
  const list = (key: string) => { const value = table.dict.lookup(PDFName.of(key)); return value instanceof PDFArray ? value.asArray().map(v => Number(table.dict.context.lookup(v)?.toString())) : [] }
  const [count, ...more] = list('Size'), outputs = list('Range').length / 2, wide = Number(table.dict.lookup(PDFName.of('BitsPerSample'))?.toString()) / 8
  if (table.dict.lookup(PDFName.of('FunctionType'))?.toString() !== '0' || more.length || !(count >= 2 && count <= 4096) || ![1, 3, 4].includes(outputs) || ![1, 2].includes(wide)) return false
  let data: Uint8Array
  try { data = decode(table, 64 * 1024, 'content-too-large', 'unknown-operator') } catch { return false }
  if (data.length !== count * outputs * wide) return false
  for (let output = 0; output < outputs; output++) {
    let turns = 0, direction = 0, last: number | undefined
    for (let n = 0; n < count; n++) {
      const at = (n * outputs + output) * wide, value = wide === 1 ? data[at] : data[at] * 256 + data[at + 1], step = Math.sign(value - (last ?? value))
      if (step && step !== direction) { turns++; direction = step }
      last = value
    }
    if (turns > MOST_PARTS) return false
  }
  return true
}
/** Undefined for a solid line. */
const dashOf = (array: number[], phase: number): Dash | undefined => {
  if (!array.length) return undefined
  if (![...array, phase].every(Number.isFinite)) fallback('unknown-operator', msg('redaction.content.operatorHasInvalidValues', 'd'))
  return { array, phase }
}
export { pdfNumber } from './removeGeometry'
const hex = (bytes: readonly number[]) => `<${bytes.map(b => b.toString(16).padStart(2, '0')).join('')}>`

/** Resources of one stream, copied on the first change (the source is never modified). */
export class StreamResources {
  private copy?: PDFDict
  private readonly added = new Set<string>()
  private readonly original: PDFDict | undefined
  private readonly context: PDFContext
  constructor(original: PDFDict | undefined, context: PDFContext) { this.original = original; this.context = context }
  get source() { return this.original }
  get changed() { return !!this.copy }
  lookup(category: string, key: string | undefined) { const group = (this.copy ?? this.original)?.lookup(PDFName.of(category)); return key !== undefined && group instanceof PDFDict ? group.lookup(PDFName.of(key)) : undefined }
  /** The entry itself (a reference stays a reference). */
  entry(category: string, key: string | undefined) { const group = (this.copy ?? this.original)?.lookup(PDFName.of(category)); return key !== undefined && group instanceof PDFDict ? group.get(PDFName.of(key)) : undefined }
  /** Adds a value under a fresh name and returns the name. */
  add(category: string, value: PDFObject): string {
    if (!this.copy) {
      this.copy = this.context.obj({})
      for (const [key, entry] of this.original?.entries() ?? []) this.copy.set(key, entry)
    }
    let group = this.copy.get(PDFName.of(category))
    const existing = this.copy.lookup(PDFName.of(category))
    if (!(group instanceof PDFDict) || group === (this.original?.lookup(PDFName.of(category)))) {
      const fresh = this.context.obj({})
      if (existing instanceof PDFDict) for (const [key, entry] of existing.entries()) fresh.set(key, entry)
      this.copy.set(PDFName.of(category), fresh)
      group = fresh
    }
    const dict = group as PDFDict
    let n = 1
    while (dict.has(PDFName.of(`Rd${n}`))) n++
    dict.set(PDFName.of(`Rd${n}`), value)
    this.added.add(`${category}/Rd${n}`)
    return `Rd${n}`
  }
  /** Drops a name from the copy (a replaced object nobody draws any more must not stay reachable). */
  drop(category: string, key: string) { const group = this.copy?.lookup(PDFName.of(category)); if (group instanceof PDFDict && group !== this.original?.lookup(PDFName.of(category))) group.delete(PDFName.of(key)) }
  result() { return this.copy ?? this.original }
  /** A fresh dictionary whose XObject and Properties keep only the names in `uses` and those added here (no other original object stays reachable). */
  pruned(uses: ReadonlySet<string>): PDFDict {
    const out = this.context.obj({}), source = this.result()
    for (const [key, value] of source?.entries() ?? []) {
      const category = key.decodeText(), group = this.context.lookup(value)
      if ((category !== 'XObject' && category !== 'Properties') || !(group instanceof PDFDict)) { out.set(key, value); continue }
      const kept = this.context.obj({})
      for (const [name, entry] of group.entries()) if (uses.has(`${category}/${name.decodeText()}`) || this.added.has(`${category}/${name.decodeText()}`)) kept.set(name, entry)
      out.set(key, kept)
    }
    return out
  }
}

interface GState { ctm: Matrix; font?: RemovalFont; size: number; Tc: number; Tw: number; Th: number; TL: number; Ts: number; Tr: number; lineWidth: number; dash?: Dash; clip?: Box; fillPattern: boolean; strokePattern: boolean
  /** The fill pattern is a plain gradient. */
  fillShading: boolean
  alpha: number; strokeAlpha: number; masked: boolean; blended: boolean }
interface Span { touched: boolean; props?: ContentToken; mcid?: number }
type Piece = { kind: 'bytes'; bytes: number[] } | { kind: 'number'; value: number; raw?: string }
interface Edit { start: number; end: number; text: string }
/**
 * Removed glyphs at the end of a text operation: their compensation number is written
 * only if later text of the same text object depends on the position (Teil A step 4);
 * otherwise it would keep the width of the removed text for nothing. `dx` is the
 * text-space shift still owed; `scale` (size × Tz) turns it into a number at `edit`.
 */
interface Owed { edit: Edit; prefix: string; head: Piece[]; Tc: number; scale: number; dx: number; down: boolean }

/** The decoded content of a page or form, bounded; too much falls back. */
export function contentOf(value: PDFObject | undefined, context: PDFContext): string {
  const parts = value === undefined ? [] : value instanceof PDFArray ? value.asArray().map(v => context.lookup(v)) : [value]
  let text = ''
  for (const part of parts) {
    if (!(part instanceof PDFRawStream)) return fallback('unknown-operator', msg('redaction.content.streamMissing'))
    text += latin1(decode(part, CONTENT_LIMIT, 'content-too-large', 'unknown-operator')) + '\n'
    if (text.length > CONTENT_LIMIT) fallback('content-too-large', msg('redaction.content.pageContentTooLarge'))
  }
  return text
}

/** A copy of a stream dictionary's entries without the encoding keys. */
function streamEntries(dict: PDFDict): Record<string, PDFObject> {
  const entries: Record<string, PDFObject> = {}
  for (const [key, value] of dict.entries()) if (!STREAM_KEYS.has(key.decodeText())) entries[key.decodeText()] = value
  return entries
}

export function walk(scope: PageScope, text: string, resources: StreamResources, start: Matrix, depth: number, stream?: PDFRef, inherited?: InheritedState): Walked {
  if (depth > MAX_DEPTH) fallback('unknown-operator', msg('redaction.content.formsNestedTooDeeply'))
  if (text.length > CONTENT_LIMIT) fallback('content-too-large', msg('redaction.content.streamTooLarge'))
  let tokens: ContentToken[]
  try { tokens = contentTokens(text, 0, { length: CONTENT_LIMIT, tokens: 4_000_000 }) } catch { return fallback('unknown-operator', msg('redaction.content.cannotRead')) }
  const { areas, counts } = scope
  const edits: Edit[] = []
  const stack: GState[] = [], spans: Span[] = []
  let gs: GState = { size: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0, Tr: 0, lineWidth: 1, fillPattern: false, strokePattern: false, fillShading: false, alpha: 1, strokeAlpha: 1, masked: false, blended: false, ...inherited, ctm: start }
  let tm: Matrix = IDENTITY, tlm: Matrix = IDENTITY, subs: Subpath[] = [], pathDirty = false, clip: ContentToken | undefined, compat = 0
  let operands: ContentToken[] = []
  const kept = new Set<string>(), replaced = new Set<string>()
  let lost = false, content = false, shapes = 0
  const outlines: Point[][] = []
  const touch = () => { for (const span of spans) span.touched = true }
  const hitsArea = (shape: readonly Point[], by = 0) => areas.some(a => overlaps(shape, by ? grow(a.box, by) : a.box))

  const need = (op: string, count: number) => {
    const values = operands.slice(-count).map(t => t.kind === 'number' ? Number(t.raw) : NaN)
    if (values.length < count || !values.every(Number.isFinite)) fallback('unknown-operator', msg('redaction.content.operatorHasInvalidValues', op))
    return values
  }
  /** Painting twice shows the same as painting once. */
  const opaque = () => gs.alpha === 1 && !gs.masked && !gs.blended
  const nameOperand = (index = 0) => { const t = operands[index]; return t?.kind === 'name' ? decodeName(t.raw) : undefined }
  const isPattern = (space: string | undefined) => {
    if (space === 'Pattern') return true
    const cs = resources.lookup('ColorSpace', space)
    return cs instanceof PDFArray && nameOf(cs.lookup(0)) === 'Pattern'
  }

  /** Shows a string: returns the pieces to write when a glyph was removed, otherwise undefined. */
  const show = (bytes: Uint8Array): Piece[] | undefined => {
    const font = gs.font ?? fallback('unknown-operator', msg('redaction.content.textWithoutSelectedFont'))
    // What a glyph of a Type 3 font draws is content like any other.
    const letters = font.type3 ? areas : scope.letters ?? areas
    const pieces: Piece[] = []
    let removedAny = false, offset = 0
    for (const { code, length } of font.split(bytes)) {
      const own = Array.from(bytes.subarray(offset, offset + length))
      offset += length
      const down = font.down?.(code), advance = down ? down.advance : font.advance(code)
      if (advance === undefined) fallback('unknown-operator', msg('redaction.content.widthCharacterNotEstablished'))
      const spacing = gs.Tc + (length === 1 && code === 32 ? gs.Tw : 0)
      // Horizontal scaling moves nothing in a column.
      const moved = (advance * gs.size + spacing) * (down ? 1 : gs.Th), boxed = (font.boxWidth(code) * gs.size + spacing) * gs.Th, plain = font.boxWidth(code) * gs.size * gs.Th
      const x0 = Math.min(0, plain, boxed, moved), x1 = Math.max(0, plain, boxed, moved)
      const ya = font.ascent * gs.size, yd = font.descent * gs.size
      const m = compose(tm, gs.ctm)
      const cell = down && { a: down.cell.x0 * gs.size * gs.Th, b: down.cell.x1 * gs.size * gs.Th, c: down.cell.y0 * gs.size + gs.Ts, d: down.cell.y1 * gs.size + gs.Ts }
      const place: Box = cell ? { x0: Math.min(cell.a, cell.b), x1: Math.max(cell.a, cell.b), y0: Math.min(cell.c, cell.d), y1: Math.max(cell.c, cell.d) } : { x0, y0: Math.min(ya, yd) + gs.Ts, x1, y1: Math.max(ya, yd) + gs.Ts }
      let hit = letters.some(a => overlaps(quad(m, place), a.box))
      if (font.type3) {
        font.type3.check(code)
        if (!hit) hit = hitsArea(quad(compose(font.type3.matrix, compose([gs.size * gs.Th, 0, 0, gs.size, 0, gs.Ts], m)), font.type3.bbox))
      }
      // The end of a word that leaves the page is never seen, but would stay in the file.
      if (!hit) {
        const reach = OFF_PAGE / Math.max(1e-6, down ? Math.hypot(m[2], m[3]) : Math.hypot(m[0], m[1]))
        const far = (low: number, high: number) => [low - reach, high + reach], [from, to] = down ? far(place.y0, place.y1) : far(place.x0, place.x1), lies = quad(m, place)
        const middle = (place.x0 + place.x1) / 2, line = quad(m, down ? { x0: middle, x1: middle, y0: from, y1: to } : { x0: from, x1: to, y0: CORE.from * gs.size + gs.Ts, y1: CORE.to * gs.size + gs.Ts })
        hit = letters.some(a => runsOff(lies, line, a.box, scope.frame))
      }
      if (hit) {
        if (gs.Tr >= 4) fallback('unknown-operator', msg('redaction.content.textUsedAsClipWouldChange'))
        removedAny = lost = content = true
        counts.glyphs++
        const middle = (place.x0 + place.x1) / 2, half = (CORE.to - CORE.from) / 2 * Math.abs(gs.size)
        const box = quad(m, place), core = quad(m, down ? { ...place, x0: middle - half, x1: middle + half } : { x0, y0: CORE.from * gs.size + gs.Ts, x1, y1: CORE.to * gs.size + gs.Ts })
        const ink = down || font.type3 ? box : quad(m, { x0, y0: INK.from * gs.size + gs.Ts, x1, y1: INK.to * gs.size + gs.Ts })
        letters.forEach((a, area) => { if (overlaps(box, a.box)) scope.touchedGlyphs.push({ area, box, core, ink, along: down ? [-m[2], -m[3]] : [m[0], m[1]], hidden: gs.Tr === 3 }) })
        let shift = 0
        if (down || gs.Th !== 0) {
          if (gs.size !== 0) shift = -(advance * gs.size + spacing) * 1000 / gs.size
          else if (spacing !== 0) fallback('unknown-operator', msg('redaction.content.textWithFontSize0And'))
        }
        const last = pieces[pieces.length - 1]
        if (last?.kind === 'number' && last.raw === undefined) last.value += shift
        else pieces.push({ kind: 'number', value: shift })
      } else {
        const last = pieces[pieces.length - 1]
        if (last?.kind === 'bytes') last.bytes.push(...own)
        else pieces.push({ kind: 'bytes', bytes: own })
      }
      tm = compose(down ? translate(0, moved) : translate(moved, 0), tm)
    }
    return removedAny ? pieces : undefined
  }
  /** Writes pieces as one TJ: adjacent numbers become one; original kerning stays as written when nothing was removed next to it. */
  const writeTJ = (pieces: Piece[], Tc = gs.Tc) => {
    const parts: string[] = []
    for (let i = 0; i < pieces.length;) {
      const piece = pieces[i]
      if (piece.kind === 'bytes') {
        const bytes: number[] = []
        while (i < pieces.length && pieces[i].kind === 'bytes') bytes.push(...(pieces[i++] as { bytes: number[] }).bytes)
        parts.push(hex(bytes))
        continue
      }
      const run: { value: number; raw?: string }[] = []
      while (i < pieces.length && pieces[i].kind === 'number') run.push(pieces[i++] as { value: number; raw?: string })
      if (run.every(r => r.raw !== undefined)) parts.push(...run.map(r => r.raw!))
      else { const sum = run.reduce((s, r) => s + r.value, 0); if (Math.abs(sum) > 1e-9) parts.push(pdfNumber(sum)) }
    }
    if (!parts.length) return ''
    // pdf.js text extraction adds Tc to a number with no text before it in the TJ; with Tc 0 every reader agrees.
    if (!parts[0].startsWith('<') && Tc !== 0) return `0 Tc [${parts[0]}] TJ ${pdfNumber(Tc)} Tc${parts.length > 1 ? ` [${parts.slice(1).join(' ')}] TJ` : ''}`
    return `[${parts.join(' ')}] TJ`
  }
  const replace = (from: number, to: number, value: string) => { const edit = { start: from, end: to, text: value }; edits.push(edit); return edit }
  /** One after the other, a new one where the direction of writing changes: a shift down a column cannot be paid along a line. */
  let owed: Owed[] = []
  /** Later text depends on the position (`needed`) or a new line, matrix or text object starts. */
  const settle = (needed: boolean) => {
    for (const { edit, prefix, head, Tc, scale, dx } of owed) if (needed && Math.abs(dx) > 1e-9) {
      if (scale === 0) fallback('unknown-operator', msg('redaction.content.spacingCannotBalancedAtFontSize'))
      edit.text = (prefix + writeTJ([...head, { kind: 'number', value: -dx * 1000 / scale }], Tc)).trim() || ' '
    }
    owed = []
  }
  /** Writes a text operation that lost glyphs; numbers after its last kept glyph wait until later text needs them. */
  const rewrite = (from: number, to: number, prefix: string, pieces: Piece[]) => {
    const lastKept = pieces.map(p => p.kind === 'bytes' && p.bytes.length > 0).lastIndexOf(true)
    const head = pieces.slice(0, lastKept + 1), tail = pieces.slice(lastKept + 1) as { value: number; raw?: string }[]
    if (lastKept >= 0) settle(true)
    if (!tail.some(p => p.raw === undefined)) { replace(from, to, (prefix + writeTJ(pieces)).trim() || ' '); return }
    const edit = replace(from, to, (prefix + writeTJ(head)).trim() || ' ')
    const down = !!gs.font?.down, scale = gs.size * (down ? 1 : gs.Th), dx = -tail.reduce((sum, p) => sum + p.value, 0) / 1000 * scale
    const last = owed[owed.length - 1]
    if (last?.down === down && lastKept < 0) last.dx += dx
    else owed.push({ edit, prefix, head, Tc: gs.Tc, scale, dx, down })
  }

  const paint = (op: string, token: ContentToken) => {
    const fill = ['f', 'F', 'f*', 'B', 'B*', 'b', 'b*'].includes(op), stroke = ['S', 's', 'B', 'B*', 'b', 'b*'].includes(op)
    const points = pointsOf(subs)
    if (fill || stroke) shapes += subs.length
    const reach = stroke ? gs.lineWidth / 2 * stretch(gs.ctm) + 0.02 : 0.02
    // Letters may also be what a colour or gradient is clipped to; a clip of one rectangle is a frame.
    if (fill || stroke || clip && (subs.length > 1 || subs[0] && !subs[0].rect)) for (const sub of subs) {
      const own = pointsOf([sub])
      areas.forEach((area, n) => { if (letterShape(own, reach, area)) scope.outlined.add(n) })
    }
    const patterned = op !== 'n' && points.length > 0 && ((fill && gs.fillPattern) || (stroke && gs.strokePattern)) && hitsArea(quad(IDENTITY, boundsOf(points)), reach)
    if (patterned && ((stroke && gs.strokePattern) || !gs.fillShading || !opaque())) fallback('pattern-or-shading', msg('redaction.content.patternLiesUnderArea'))
    if (points.length) {
      const painted = { subs, source: text, fill, stroke, closing: ['s', 'b', 'b*'].includes(op), evenOdd: op.endsWith('*'), ctm: gs.ctm, dash: gs.dash, solid: gs.strokeAlpha === 1 && !gs.masked && !gs.blended }, boxes = areas.map(a => grow(a.box, CUT_MARGIN))
      const around = () => {
        const outline = cutPath({ ...painted, fill: false }, boxes), last = subs[subs.length - 1]
        return { text: [fillAround(painted, boxes), stroke ? outline?.text ?? `${text.slice(subs[0].from, last.to)}${painted.closing ? ' h' : ''} S` : ''].filter(Boolean).join('\n'), count: Math.max(1, outline?.count ?? 0) }
      }
      const cut = op === 'n' ? undefined : patterned ? around() : cutPath(painted, boxes)
      const clipCut = clip ? cutClip({ ...painted, evenOdd: clip.raw === 'W*' }, boxes) : undefined
      // Fill and outline of one operator never show through each other; drawn apart they would.
      if (cut && fill && stroke && (gs.strokeAlpha !== 1 || gs.masked || gs.blended)) fallback('filled-path-crossing', msg('redaction.content.drawingCannotReadSafely'))
      if (cut || clipCut) {
        const last = subs[subs.length - 1], original = text.slice(subs[0].from, last.to)
        if (pathDirty || (clip && clip.start < last.to)) fallback('filled-path-crossing', msg('redaction.content.drawingCannotReadSafely'))
        const paintText = op === 'n' ? '' : cut ? cut.text : `${original} ${op}`
        const clipText = clip ? `${clipCut ? clipCut.text : original} ${clip.raw} n` : ''
        replace(subs[0].from, token.end, [paintText, clipText].filter(Boolean).join('\n') || ' ')
        counts.paths += Math.max(cut?.count ?? 0, clipCut?.count ?? 0)
        // A clip of one rectangle is a frame; any other shape could itself be what the area covers.
        if (cut || subs.length > 1 || !subs[0].rect) {
          lost = true
          outlines.push(...subs.map(sub => pointsOf([sub])))
        }
        touch()
      }
    }
    if (clip && points.length) gs.clip = meet(gs.clip, boundsOf(points))
    clip = undefined
    subs = []
    pathDirty = false
  }
  const current = () => subs[subs.length - 1] ?? fallback('unknown-operator', msg('redaction.content.pathHasNoStartingPoint'))
  /** The subpath a segment continues; after h a new one starts at the same point. */
  const open = (from: number) => {
    const sub = current()
    if (!sub.closed) return sub
    const next: Subpath = { start: sub.start, segs: [], closed: false, rect: false, implicit: true, from, to: from }
    subs.push(next)
    return next
  }
  const opStart = (token: ContentToken) => operands[0]?.start ?? token.start
  const at = (x: number, y: number) => map(gs.ctm, x, y)

  const drawForm = (key: string, object: PDFRawStream, token: ContentToken, source: PDFRef | undefined) => {
    const matrix = object.dict.lookup(PDFName.of('Matrix'))
    const values = matrix instanceof PDFArray ? matrix.asArray().map(v => Number(object.dict.context.lookup(v)?.toString())) : [1, 0, 0, 1, 0, 0]
    if (values.length !== 6 || !values.every(Number.isFinite)) fallback('unknown-operator', msg('redaction.content.formHasInvalidMatrix'))
    const own = object.dict.lookup(PDFName.of('Resources'))
    const inner = new StreamResources(own instanceof PDFDict ? own : resources.source, object.dict.context)
    const ref = resources.entry('XObject', key)
    const { ctm, ...state } = gs
    const result = walk(scope, latin1(decode(object, CONTENT_LIMIT, 'content-too-large', 'unknown-operator')), inner, compose(values as unknown as Matrix, ctm), depth + 1, ref instanceof PDFRef ? ref : undefined, state)
    // A form without resources of its own uses the caller's names: those it draws unchanged stay there.
    if (!own) { for (const use of result.uses) kept.add(use); for (const name of result.replaced) replaced.add(name) }
    if (!result.changed) { kept.add(`XObject/${key}`); return }
    if (inner.changed && own && scope.shared(object.dict.get(PDFName.of('Resources')))) fallback('shared-object', msg('redaction.content.formSharesResourcesWithOtherObjects'))
    replaced.add(`XObject/${key}`)
    const entries = streamEntries(object.dict)
    // The copy always names its resources, so the caller can drop the original form.
    const innerResources = own ? inner.result() : inner.pruned(result.uses)
    if (innerResources) entries.Resources = innerResources
    const copy = object.dict.context.register(object.dict.context.flateStream(bytesOf(result.text), entries))
    const frame = source && scope.frames?.get(source)
    const onlyFrame = !!frame && !result.content && result.shapes <= MOST_FRAME_SHAPES && result.outlines.every(outline => alongEdge(outline, frame))
    if (source) scope.copies.record(source, copy, result.lost && !onlyFrame)
    if (result.lost) lost = content = true
    replace(token.start, token.end, `/${resources.add('XObject', copy)}`)
    touch()
  }
  const closeSpan = (span: Span) => {
    const named = span.props?.kind === 'name' ? `Properties/${decodeName(span.props.raw)}` : undefined
    if (!span.touched) { if (named) kept.add(named); return }
    if (span.mcid !== undefined) scope.marked.push({ stream, mcid: span.mcid })
    const props = span.props
    if (props?.kind === 'dict' && props.items) {
      const pairs: string[] = []
      let dropped = false
      for (let k = 0; k + 1 < props.items.length; k += 2) {
        if (props.items[k].kind === 'name' && ATTRIBUTES.has(decodeName(props.items[k].raw))) { dropped = true; continue }
        pairs.push(`${props.items[k].raw} ${props.items[k + 1].raw}`)
      }
      if (dropped) { lost = content = true; replace(props.start, props.end, `<< ${pairs.join(' ')} >>`) }
    } else if (props?.kind === 'name') {
      const dict = resources.lookup('Properties', decodeName(props.raw))
      if (dict instanceof PDFDict && [...ATTRIBUTES].some(key => dict.has(PDFName.of(key)))) {
        const copy = dict.context.obj({})
        for (const [key, value] of dict.entries()) if (!ATTRIBUTES.has(key.decodeText())) copy.set(key, value)
        replace(props.start, props.end, `/${resources.add('Properties', copy)}`)
        replaced.add(named!)
        lost = content = true
      } else if (named) kept.add(named)
    }
  }
  const mcidOf = (props: ContentToken | undefined) => {
    if (props?.kind === 'dict' && props.items) {
      for (let k = 0; k + 1 < props.items.length; k += 2) if (props.items[k].raw === '/MCID' && props.items[k + 1].kind === 'number') return Number(props.items[k + 1].raw)
      return undefined
    }
    const dict = props?.kind === 'name' ? resources.lookup('Properties', decodeName(props.raw)) : undefined
    const value = dict instanceof PDFDict ? dict.lookup(PDFName.of('MCID')) : undefined
    return value !== undefined && Number.isInteger(Number(value.toString())) ? Number(value.toString()) : undefined
  }

  for (const token of tokens) {
    if (token.kind !== 'operator' || token.raw === 'true' || token.raw === 'false' || token.raw === 'null') { operands.push(token); continue }
    const op = token.raw
    if (subs.length && !PATH_OPERATORS.has(op)) pathDirty = true
    switch (op) {
      case 'q': stack.push({ ...gs }); break
      case 'Q': gs = stack.pop() ?? fallback('unknown-operator', msg('redaction.content.qWithoutMatchingQ')); break
      case 'cm': gs.ctm = compose(need(op, 6) as unknown as Matrix, gs.ctm); break
      case 'w': gs.lineWidth = Math.abs(need(op, 1)[0]); break
      case 'J': case 'j': case 'M': case 'ri': case 'i': case 'MP': case 'DP': case 'd0': case 'd1': break
      case 'd': { const dash = operands[0]; if (dash?.kind !== 'array') fallback('unknown-operator', msg('redaction.content.operatorHasInvalidValues', 'd')); gs.dash = dashOf((dash.items ?? []).map(t => Number(t.raw)), Number(operands[1]?.raw)); break }
      case 'BX': compat++; break
      case 'EX': compat = Math.max(0, compat - 1); break
      case 'gs': {
        const state = resources.lookup('ExtGState', nameOperand())
        if (!(state instanceof PDFDict)) fallback('unknown-operator', msg('redaction.content.graphicsStateMissing'))
        const font = state.lookup(PDFName.of('Font'))
        if (font instanceof PDFArray) {
          const dict = state.context.lookup(font.get(0)), size = Number(state.context.lookup(font.get(1))?.toString())
          if (!(dict instanceof PDFDict) || !Number.isFinite(size)) fallback('unknown-operator', msg('redaction.content.graphicsStateSetsInvalidFont'))
          gs.font = scope.fonts.get(dict); gs.size = size
        }
        const alpha = state.lookup(PDFName.of('ca')), blend = state.lookup(PDFName.of('BM')), soft = state.lookup(PDFName.of('SMask'))
        if (alpha !== undefined) gs.alpha = Number(alpha.toString())
        const strokeAlpha = state.lookup(PDFName.of('CA'))
        if (strokeAlpha !== undefined) gs.strokeAlpha = Number(strokeAlpha.toString())
        if (blend !== undefined) gs.blended = !['Normal', 'Compatible'].includes(nameOf(blend) ?? '')
        if (soft !== undefined) gs.masked = nameOf(soft) !== 'None'
        const width = Number(state.lookup(PDFName.of('LW'))?.toString())
        if (Number.isFinite(width)) gs.lineWidth = Math.abs(width)
        const dash = state.lookup(PDFName.of('D'))
        if (dash instanceof PDFArray) { const pattern = dash.lookup(0); gs.dash = dashOf(pattern instanceof PDFArray ? pattern.asArray().map(v => Number(state.context.lookup(v)?.toString())) : [NaN], Number(dash.lookup(1)?.toString())) }
        const mask = state.lookup(PDFName.of('SMask')), group = mask instanceof PDFDict ? mask.lookup(PDFName.of('G')) : undefined
        if (group instanceof PDFRawStream) {
          const own = group.dict.lookup(PDFName.of('Resources'))
          const result = walk({ ...scope, counts: { glyphs: 0, images: 0, paths: 0, annotations: 0 }, marked: [] }, latin1(decode(group, CONTENT_LIMIT, 'content-too-large', 'unknown-operator')), new StreamResources(own instanceof PDFDict ? own : resources.source, group.dict.context), gs.ctm, depth + 1)
          if (result.changed) fallback('unknown-operator', msg('redaction.content.softMaskTouchesArea'))
        } else if (mask !== undefined && nameOf(mask) !== 'None') fallback('unknown-operator', msg('redaction.content.softMaskCannotRead'))
        break
      }
      case 'CS': case 'cs': {
        const pattern = isPattern(nameOperand())
        if (op === 'CS') gs.strokePattern = pattern; else gs.fillPattern = pattern
        break
      }
      case 'SC': case 'SCN': case 'sc': break
      case 'scn': {
        const last = operands[operands.length - 1], pattern = last?.kind === 'name' ? resources.lookup('Pattern', decodeName(last.raw)) : undefined
        gs.fillShading = pattern instanceof PDFDict && pattern.lookup(PDFName.of('PatternType'))?.toString() === '2' && plainGradient(pattern.lookup(PDFName.of('Shading'))) && !pattern.has(PDFName.of('ExtGState'))
        break
      }
      case 'g': case 'rg': case 'k': gs.fillPattern = false; break
      case 'G': case 'RG': case 'K': gs.strokePattern = false; break
      case 'm': { const [x, y] = need(op, 2); subs.push({ start: at(x, y), segs: [], closed: false, rect: false, implicit: false, from: opStart(token), to: token.end }); break }
      case 'l': { const [x, y] = need(op, 2), sub = open(opStart(token)); sub.segs.push({ kind: 'l', p: at(x, y) }); sub.to = token.end; break }
      case 'c': case 'v': case 'y': {
        const v = need(op, op === 'c' ? 6 : 4), sub = open(opStart(token)), last = sub.segs[sub.segs.length - 1], p0 = last ? (last.kind === 'l' ? last.p : last.p3) : sub.start
        const [p1, p2, p3] = op === 'c' ? [at(v[0], v[1]), at(v[2], v[3]), at(v[4], v[5])] : op === 'v' ? [p0, at(v[0], v[1]), at(v[2], v[3])] : [at(v[0], v[1]), at(v[2], v[3]), at(v[2], v[3])]
        sub.segs.push({ kind: 'c', p1, p2, p3 }); sub.to = token.end
        break
      }
      case 'h': { const sub = subs[subs.length - 1]; if (sub) { sub.closed = true; sub.to = token.end } break }
      case 're': {
        const [x, y, w, h] = need(op, 4)
        subs.push({ start: at(x, y), segs: [{ kind: 'l', p: at(x + w, y) }, { kind: 'l', p: at(x + w, y + h) }, { kind: 'l', p: at(x, y + h) }], closed: true, rect: true, implicit: false, from: opStart(token), to: token.end })
        break
      }
      case 'W': case 'W*': clip = token; break
      case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': paint(op, token); break
      case 'sh': {
        const shading = resources.lookup('Shading', nameOperand())
        const dict = shading instanceof PDFRawStream ? shading.dict : shading instanceof PDFDict ? shading : fallback('unknown-operator', msg('redaction.content.shadingMissing'))
        const bbox = dict.lookup(PDFName.of('BBox'))
        const EVERYWHERE = 20_000
        // Without a clip a gradient fills the page, however large.
        let region: Box = gs.clip ?? { x0: -EVERYWHERE, y0: -EVERYWHERE, x1: EVERYWHERE, y1: EVERYWHERE }
        if (bbox instanceof PDFArray) {
          const b = bbox.asArray().map(v => Number(dict.context.lookup(v)?.toString()))
          if (b.length === 4 && b.every(Number.isFinite)) region = meet(region, boundsOf(quad(gs.ctm, { x0: b[0], y0: b[1], x1: b[2], y1: b[3] })))
        }
        if (region.x1 > region.x0 && region.y1 > region.y0 && hitsArea(quad(IDENTITY, region))) {
          if (!opaque() || !plainGradient(shading)) return fallback('pattern-or-shading', msg('redaction.content.shadingLiesUnderArea'))
          const { user } = userSpace(gs.ctm)
          replace(operands[0].start, token.end, lappedPieces(region, areas.map(a => grow(a.box, CUT_MARGIN))).map(piece => `q ${pieceOutline(piece, user)} W n ${operands[0].raw} sh Q`).join('\n') || ' ')
          counts.paths++; lost = content = true; touch()
        }
        break
      }
      case 'Do': {
        const key = nameOperand(), entry = resources.entry('XObject', key)
        // An object an earlier drawing redacted is drawn as that copy (the original goes from the file).
        const source = entry instanceof PDFRef ? scope.copies.latest(entry) ?? entry : undefined
        const found = resources.lookup('XObject', key), object = source && found instanceof PDFRawStream ? found.dict.context.lookup(source) : found
        if (!(object instanceof PDFRawStream) || key === undefined) return fallback('unknown-operator', msg('redaction.file.drawnObjectMissing'))
        const subtype = nameOf(object.dict.lookup(PDFName.of('Subtype')))
        if (subtype === 'Image') {
          const copy = redactImage(object, gs.ctm, areas)
          if (copy && source) scope.copies.record(source, copy, true)
          if (copy) { replace(operands[0].start, operands[0].end, `/${resources.add('XObject', copy)}`); counts.images++; lost = content = true; touch(); replaced.add(`XObject/${key}`) } else kept.add(`XObject/${key}`)
        } else if (subtype === 'Form') drawForm(key, object, operands[0], source)
        else fallback('unknown-operator', msg('redaction.file.unsupportedObject', subtype ?? '?'))
        break
      }
      case 'BI': {
        if (!pixelBoxes(areas).some(a => overlaps(unitSquare(gs.ctm), a.box))) break
        const copy = redactImage(inlineObject(text, token.start + 2, scope.context, name => resources.lookup('ColorSpace', name)), gs.ctm, areas)
        if (copy) { replace(token.start, token.end, `/${resources.add('XObject', copy)} Do`); counts.images++; lost = content = true; touch() }
        break
      }
      case 'BT': settle(false); tm = tlm = IDENTITY; break
      case 'ET': settle(false); break
      case 'Tc': gs.Tc = need(op, 1)[0]; break
      case 'Tw': gs.Tw = need(op, 1)[0]; break
      case 'Tz': gs.Th = need(op, 1)[0] / 100; break
      case 'TL': gs.TL = need(op, 1)[0]; break
      case 'Ts': gs.Ts = need(op, 1)[0]; break
      case 'Tr': gs.Tr = need(op, 1)[0]; break
      case 'Tf': {
        const dict = resources.lookup('Font', nameOperand())
        if (!(dict instanceof PDFDict)) fallback('unknown-operator', msg('redaction.font.missing'))
        gs.size = need(op, 1)[0]; gs.font = scope.fonts.get(dict)
        break
      }
      case 'Td': case 'TD': { settle(false); const [x, y] = need(op, 2); if (op === 'TD') gs.TL = -y; tm = tlm = compose(translate(x, y), tlm); break }
      case 'Tm': settle(false); tm = tlm = need(op, 6) as unknown as Matrix; break
      case 'T*': settle(false); tm = tlm = compose(translate(0, -gs.TL), tlm); break
      case 'Tj': case "'": case '"': {
        let prefix = ''
        if (op === '"') {
          const [aw, ac] = operands.slice(-3, -1).map(t => t.kind === 'number' ? Number(t.raw) : NaN)
          if (operands.length < 3 || !Number.isFinite(aw) || !Number.isFinite(ac)) fallback('unknown-operator', msg('redaction.content.operatorHasInvalidValues', '"'))
          gs.Tw = aw; gs.Tc = ac; prefix = `${operands[operands.length - 3].raw} Tw ${operands[operands.length - 2].raw} Tc T* ` }
        else if (op === "'") prefix = 'T* '
        if (op !== 'Tj') { settle(false); tm = tlm = compose(translate(0, -gs.TL), tlm) }
        const str = operands[operands.length - 1]
        if (str?.kind !== 'string' || !str.bytes) return fallback('unknown-operator', msg('redaction.content.operatorWithoutText', op))
        const pieces = show(str.bytes)
        if (pieces) { rewrite(operands[operands.length - (op === '"' ? 3 : 1)].start, token.end, prefix, pieces); touch() }
        else if (str.bytes.length) settle(true)
        break
      }
      case 'TJ': {
        const array = operands[operands.length - 1]
        if (array?.kind !== 'array' || !array.items) return fallback('unknown-operator', msg('redaction.content.tjWithoutArray'))
        const pieces: Piece[] = []
        let removed = false
        for (const item of array.items) {
          if (item.kind === 'string' && item.bytes) {
            const shown = show(item.bytes)
            if (shown) { removed = true; pieces.push(...shown) } else pieces.push({ kind: 'bytes', bytes: Array.from(item.bytes) })
          } else if (item.kind === 'number' && Number.isFinite(Number(item.raw))) {
            pieces.push({ kind: 'number', value: Number(item.raw), raw: item.raw })
            const by = -Number(item.raw) / 1000 * gs.size
            tm = compose(gs.font?.down ? translate(0, by) : translate(by * gs.Th, 0), tm)
          } else return fallback('unknown-operator', msg('redaction.content.tjContainsInvalidEntry'))
        }
        if (removed) { rewrite(array.start, token.end, '', pieces); touch() }
        else if (pieces.some(p => p.kind === 'bytes' && p.bytes.length)) settle(true)
        break
      }
      case 'BMC': spans.push({ touched: false }); break
      case 'BDC': { const props = operands[operands.length - 1]; spans.push({ touched: false, props, mcid: mcidOf(props) }); break }
      case 'EMC': { const span = spans.pop(); if (span) closeSpan(span); break }
      default: if (!compat) fallback('unknown-operator', msg('redaction.content.unknownOperator', op))
    }
    operands = []
  }
  settle(false)
  while (spans.length) closeSpan(spans.pop()!)
  for (const entry of replaced) if (!kept.has(entry)) { const at = entry.indexOf('/'); resources.drop(entry.slice(0, at), entry.slice(at + 1)) }
  edits.sort((a, b) => a.start - b.start)
  let out = '', cursor = 0
  for (const edit of edits) {
    if (edit.start < cursor) fallback('unknown-operator', msg('redaction.file.changesOverlap'))
    out += text.slice(cursor, edit.start) + edit.text
    cursor = edit.end
  }
  out += text.slice(cursor)
  return { text: out, changed: edits.length > 0, lost, content, outlines, shapes, depth: stack.length, uses: kept, replaced }
}
