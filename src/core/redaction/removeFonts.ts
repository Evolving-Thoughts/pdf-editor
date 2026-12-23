/**
 * Font metrics of the remover: how shown bytes split into codes, the exact
 * displacement renderers use (for the compensation number) and a glyph box at
 * least as large as the verifier's (advance × Ascent/Descent, Type3 FontBBox).
 */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, StandardFontEmbedder, StandardFonts, type PDFObject } from 'pdf-lib'
import { contentTokens } from '../sourceText/contentTokens'
import { baseEncoding, STANDARD_ENCODING } from '../sourceText/fontTables'
import { boundsOf, type Box, type Matrix, type Point } from './removeGeometry'
import { Fallback, fallback } from './removePlan'
import { CONTENT_LIMIT, decode, latin1 } from './removeStreams'
import { msg } from '../../i18n'
import { nameOf } from '../sourceText/bytes'

interface ShownCode { code: number; length: number }
export interface RemovalFont {
  split(bytes: Uint8Array): ShownCode[]
  /** Horizontal displacement per unit font size as renderers apply it; undefined when the file does not prove it. */
  advance(code: number): number | undefined
  /** Width per unit font size for the glyph box. */
  boxWidth(code: number): number
  ascent: number
  descent: number
  /** A font that writes downwards: the displacement along the column (negative is down) and the cell of a glyph as seen from the
   *  text position, both per unit font size. */
  down?(code: number): { advance: number; cell: Box }
  /** Type3 only: FontMatrix and FontBBox (glyph space); `check` proves a glyph procedure paints inside the box. */
  type3?: { matrix: Matrix; bbox: Box; check(code: number): void }
}

const name = (key: string) => PDFName.of(key)
const numberOf = (value: PDFObject | undefined) => value instanceof PDFNumber && Number.isFinite(value.asNumber()) ? value.asNumber() : undefined
function numbers(dict: PDFDict, key: string): number[] | undefined {
  const value = dict.lookup(name(key))
  return value instanceof PDFArray ? value.asArray().map(v => numberOf(dict.context.lookup(v)) ?? NaN) : undefined
}
const STANDARD: Record<string, StandardFonts> = Object.fromEntries(Object.values(StandardFonts).map(v => [v, v]))
Object.assign(STANDARD, {
  Arial: StandardFonts.Helvetica, 'Arial,Bold': StandardFonts.HelveticaBold, 'Arial,Italic': StandardFonts.HelveticaOblique, 'Arial,BoldItalic': StandardFonts.HelveticaBoldOblique,
  TimesNewRoman: StandardFonts.TimesRoman, 'TimesNewRoman,Bold': StandardFonts.TimesRomanBold, 'TimesNewRoman,Italic': StandardFonts.TimesRomanItalic, 'TimesNewRoman,BoldItalic': StandardFonts.TimesRomanBoldItalic,
  CourierNew: StandardFonts.Courier, 'CourierNew,Bold': StandardFonts.CourierBold, 'CourierNew,Italic': StandardFonts.CourierOblique, 'CourierNew,BoldItalic': StandardFonts.CourierBoldOblique,
})
type StandardName = Parameters<typeof StandardFontEmbedder.for>[0]
const afm = (standard: StandardFonts) => StandardFontEmbedder.for(standard as unknown as StandardName).font
const descriptorOf = (dict: PDFDict) => { const d = dict.lookup(name('FontDescriptor')); return d instanceof PDFDict ? d : undefined }
const embedded = (descriptor: PDFDict | undefined) => ['FontFile', 'FontFile2', 'FontFile3'].some(key => descriptor?.has(name(key)))

/** Ascent and descent per unit size: FontDescriptor, else FontBBox, else the AFM, else 1 / −0.25. */
function heights(dict: PDFDict, standard: StandardFonts | undefined) {
  const descriptor = descriptorOf(dict)
  const ascent = descriptor && numberOf(descriptor.lookup(name('Ascent'))), descent = descriptor && numberOf(descriptor.lookup(name('Descent')))
  if (ascent !== undefined && descent !== undefined && (ascent > 0 || descent < 0)) return { ascent: Math.max(ascent, descent) / 1000, descent: Math.min(ascent, descent, 0) / 1000 }
  const bbox = (descriptor && numbers(descriptor, 'FontBBox')) ?? numbers(dict, 'FontBBox')
  if (bbox && bbox.length === 4 && bbox.every(Number.isFinite) && (bbox[1] || bbox[3])) return { ascent: Math.max(bbox[1], bbox[3], 0) / 1000, descent: Math.min(bbox[1], bbox[3], 0) / 1000 }
  if (standard) {
    // Symbol and ZapfDingbats name no ascender: their box is what they have.
    const font = afm(standard), box = font.FontBBox
    return { ascent: Number(font.Ascender ?? box[3]) / 1000, descent: Math.min(0, Number(font.Descender ?? box[1])) / 1000 }
  }
  return { ascent: 1, descent: -0.25 }
}

/** Code → glyph name of the font's own encoding: Symbol and ZapfDingbats have one each. */
function ownNames(standard: StandardFonts): string[] {
  const { encoding } = StandardFontEmbedder.for(standard as unknown as StandardName), names: string[] = []
  for (const point of encoding.supportedCodePoints) { const glyph = encoding.encodeUnicodeCodePoint(point); names[glyph.code] = glyph.name }
  return names
}
/** Code → glyph name from the PDF (base encoding and Differences). */
function glyphNames(dict: PDFDict, fallbackBase: readonly string[] | undefined): (string | undefined)[] {
  const encoding = dict.lookup(name('Encoding'))
  const baseName = encoding instanceof PDFDict ? nameOf(encoding.lookup(name('BaseEncoding'))) : nameOf(encoding)
  const base = baseEncoding(baseName) ?? fallbackBase
  const names: (string | undefined)[] = Array.from({ length: 256 }, (_, code) => base?.[code])
  const differences = encoding instanceof PDFDict ? encoding.lookup(name('Differences')) : undefined
  if (differences instanceof PDFArray) {
    let code = 0
    for (const item of differences.asArray().map(v => dict.context.lookup(v))) {
      if (item instanceof PDFNumber) code = item.asNumber()
      else if (item instanceof PDFName) { if (code >= 0 && code < 256) names[code] = item.decodeText(); code++ }
    }
  }
  return names
}
/**
 * Writes the metrics of Symbol and ZapfDingbats into the file. A font dictionary may leave them out
 * because every viewer knows them; the cross-check measures only what the file or the AFM's ascender says.
 */
function describeSymbols(dict: PDFDict, standard: StandardFonts, names: readonly (string | undefined)[]) {
  const context = dict.context, font = afm(standard), box = [...font.FontBBox]
  if (dict.lookup(name('Widths')) === undefined) {
    const widths = Array.from({ length: 256 }, (_, code) => { const w = names[code] ? Number(font.getWidthOfGlyph(names[code]!)) : 0; return Number.isFinite(w) ? w : 0 })
    dict.set(name('FirstChar'), PDFNumber.of(0)); dict.set(name('LastChar'), PDFNumber.of(255)); dict.set(name('Widths'), context.obj(widths))
  }
  const metrics = { FontBBox: context.obj(box), Ascent: PDFNumber.of(box[3]), Descent: PDFNumber.of(box[1]) }
  const descriptor = descriptorOf(dict)
  if (descriptor) for (const [key, value] of Object.entries(metrics)) descriptor.set(name(key), value)
  else dict.set(name('FontDescriptor'), context.register(context.obj({ Type: 'FontDescriptor', FontName: standard, Flags: 4, ItalicAngle: 0, CapHeight: box[3], StemV: 80, ...metrics })))
}
const singleBytes = (bytes: Uint8Array) => Array.from(bytes, code => ({ code, length: 1 }))

function simpleFont(dict: PDFDict, describe: (write: () => void) => void): RemovalFont {
  const descriptor = descriptorOf(dict), fontName = nameOf(dict.lookup(name('BaseFont'))), base = fontName?.replace(/^[A-Z]{6}\+/, '')
  const standard = base && !embedded(descriptor) ? STANDARD[base] : undefined
  const symbolic = standard === StandardFonts.Symbol || standard === StandardFonts.ZapfDingbats
  const encoding = dict.lookup(name('Encoding'))
  // Another base encoding on a symbol font, or a subset of one that is not in the file: renderers disagree on what it draws, so its widths stay unproven.
  const foreign = symbolic && (fontName !== base || (encoding instanceof PDFDict ? encoding.has(name('BaseEncoding')) : encoding !== undefined))
  const names = glyphNames(dict, standard && (symbolic ? ownNames(standard) : STANDARD_ENCODING))
  if (symbolic && !foreign) describe(() => describeSymbols(dict, standard, names))
  const widths = numbers(dict, 'Widths'), first = numberOf(dict.lookup(name('FirstChar'))) ?? 0
  const missing = descriptor ? numberOf(descriptor.lookup(name('MissingWidth'))) : undefined
  const metrics = standard ? afm(standard) : undefined
  const bbox = (descriptor && numbers(descriptor, 'FontBBox')) ?? (metrics ? [...metrics.FontBBox] : undefined)
  const widest = bbox && bbox.length === 4 && bbox[2] - bbox[0] > 0 ? bbox[2] - bbox[0] : 1000
  const fromAfm = (code: number) => { const glyph = names[code]; const w = metrics && glyph && !foreign ? Number(metrics.getWidthOfGlyph(glyph)) : NaN; return Number.isFinite(w) ? w : undefined }
  const listed = (code: number) => { const w = widths && code >= first && code < first + widths.length ? widths[code - first] : undefined; return w !== undefined && Number.isFinite(w) ? w : undefined }
  return {
    ...heights(dict, standard),
    split: singleBytes,
    advance(code) {
      if (widths) { const w = listed(code) ?? missing; return w === undefined ? undefined : w / 1000 }
      const w = fromAfm(code)
      return w === undefined ? undefined : w / 1000
    },
    boxWidth(code) {
      const w = listed(code) ?? (widths ? missing : undefined)
      if (w !== undefined) return w / 1000
      const candidates = [missing, fromAfm(code)].filter((v): v is number => v !== undefined)
      return (candidates.length ? Math.max(...candidates) : widest) / 1000
    },
  }
}

/** Where a glyph's origin lies in a font that writes downwards, unless it says otherwise, and how high its cell reaches above the baseline. */
const CELL_TOP = 880
/** The metrics for writing downwards (ISO 32000, 9.7.4.3): `W2`, else `DW2` and half the width. */
function downwards(kid: PDFDict, width: (cid: number) => number): (cid: number) => { advance: number; cell: Box } {
  const invalid = () => fallback('unknown-operator', msg('redaction.font.invalidCidWidths'))
  const usual = kid.has(name('DW2')) ? numbers(kid, 'DW2') : [CELL_TOP, -1000]
  if (usual?.length !== 2 || !usual.every(Number.isFinite)) return invalid()
  const own = new Map<number, readonly number[]>(), list = kid.lookup(name('W2'))
  if (list instanceof PDFArray) {
    const items = list.asArray().map(item => kid.context.lookup(item))
    for (let i = 0; i < items.length;) {
      const from = numberOf(items[i]), next = items[i + 1]
      if (from === undefined) return invalid()
      if (next instanceof PDFArray) {
        const values = next.asArray().map(item => numberOf(kid.context.lookup(item)) ?? NaN)
        if (values.length % 3 || !values.every(Number.isFinite)) return invalid()
        for (let k = 0; k < values.length; k += 3) own.set(from + k / 3, values.slice(k, k + 3))
        i += 2
      } else {
        const to = numberOf(next), values = items.slice(i + 2, i + 5).map(item => numberOf(item) ?? NaN)
        if (to === undefined || to > 0xffff || values.length !== 3 || !values.every(Number.isFinite)) return invalid()
        for (let cid = from; cid <= to; cid++) own.set(cid, values)
        i += 5
      }
    }
  } else if (list !== undefined) return invalid()
  return cid => {
    const wide = width(cid), [advance, x, y] = own.get(cid) ?? [usual[1], wide * 500, usual[0]], top = (CELL_TOP - y) / 1000
    return { advance: advance / 1000, cell: { x0: Math.min(0, wide) - x / 1000, x1: Math.max(0, wide) - x / 1000, y0: top + Math.min(advance / 1000, -1), y1: top } }
  }
}

function type0Font(dict: PDFDict): RemovalFont {
  const encoding = nameOf(dict.lookup(name('Encoding')))
  if (encoding !== 'Identity-H' && encoding !== 'Identity-V') fallback('unknown-operator', msg('redaction.font.usesCmapThatReaderDoesNot'))
  const kids = dict.lookup(name('DescendantFonts')), kid = kids instanceof PDFArray && kids.size() === 1 ? dict.context.lookup(kids.get(0)) : undefined
  if (!(kid instanceof PDFDict)) return fallback('unknown-operator', msg('redaction.font.cidFontHasNoDescendantFont'))
  const widths = new Map<number, number>(), ranges: { low: number; high: number; w: number }[] = []
  const w = kid.lookup(name('W'))
  if (w instanceof PDFArray) {
    const items = w.asArray().map(x => kid.context.lookup(x))
    for (let i = 0; i < items.length;) {
      const start = numberOf(items[i]), next = items[i + 1]
      if (start === undefined) fallback('unknown-operator', msg('redaction.font.invalidCidWidths'))
      if (next instanceof PDFArray) { next.asArray().forEach((v, k) => { const value = numberOf(kid.context.lookup(v)); if (value === undefined) fallback('unknown-operator', msg('redaction.font.invalidCidWidths')); widths.set(start! + k, value!) }); i += 2 }
      else {
        const end = numberOf(next), value = numberOf(items[i + 2])
        if (end === undefined || value === undefined) fallback('unknown-operator', msg('redaction.font.invalidCidWidths'))
        ranges.push({ low: start!, high: end!, w: value! }); i += 3
      }
    }
  } else if (w !== undefined) fallback('unknown-operator', msg('redaction.font.invalidCidWidths'))
  const dw = numberOf(kid.lookup(name('DW'))) ?? 1000
  const width = (cid: number) => (widths.get(cid) ?? ranges.find(r => cid >= r.low && cid <= r.high)?.w ?? dw) / 1000
  return {
    ...heights(kid, undefined),
    split(bytes) {
      if (bytes.length % 2) fallback('unknown-operator', msg('redaction.content.textEndsInMiddleTwoByte'))
      const out: ShownCode[] = []
      for (let i = 0; i < bytes.length; i += 2) out.push({ code: bytes[i] * 256 + bytes[i + 1], length: 2 })
      return out
    },
    advance: width,
    boxWidth: width,
    ...(encoding === 'Identity-V' ? { down: downwards(kid, width) } : {}),
  }
}

/** Painted bounds of a Type3 glyph procedure in glyph space; anything but paths and colours is not safely readable. */
function procedureBounds(proc: PDFRawStream): { paint?: Box; declared?: Box } {
  const tokens = contentTokens(latin1(decode(proc, CONTENT_LIMIT, 'type3-geometry', 'type3-geometry')))
  const points: Point[] = [], stack: { m: Matrix; w: number }[] = []
  let m: Matrix = [1, 0, 0, 1, 0, 0], lineWidth = 1, path: Point[] = [], declared: Box | undefined
  const operands: number[] = []
  const at = (x: number, y: number): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
  for (const t of tokens) {
    if (t.kind === 'number') { operands.push(Number(t.raw)); continue }
    if (t.kind !== 'operator') { operands.push(NaN); continue }
    const v = operands.splice(0)
    const need = (count: number) => { const last = v.slice(-count); if (last.length < count || !last.every(Number.isFinite)) fallback('type3-geometry', msg('redaction.type3.operatorInvalid', t.raw)); return last }
    switch (t.raw) {
      case 'd0': need(2); break
      case 'd1': { const [, , x0, y0, x1, y1] = need(6); declared = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) }; break }
      case 'q': stack.push({ m, w: lineWidth }); break
      case 'Q': { const s = stack.pop(); if (!s) fallback('type3-geometry', msg('redaction.type3.qWithoutQ')); m = s!.m; lineWidth = s!.w; break }
      case 'cm': { const [a, b, c, d, e, f] = need(6); m = [a * m[0] + b * m[2], a * m[1] + b * m[3], c * m[0] + d * m[2], c * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]]; break }
      case 'w': lineWidth = Math.abs(need(1)[0]); break
      case 'm': case 'l': { const [x, y] = need(2); path.push(at(x, y)); break }
      case 'c': { const p = need(6); path.push(at(p[0], p[1]), at(p[2], p[3]), at(p[4], p[5])); break }
      case 'v': case 'y': { const p = need(4); path.push(at(p[0], p[1]), at(p[2], p[3])); break }
      case 're': { const [x, y, w, h] = need(4); path.push(at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)); break }
      case 'h': case 'W': case 'W*': break
      case 'S': case 's': case 'B': case 'B*': case 'b': case 'b*': {
        const grow = lineWidth / 2 * Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]))
        for (const [x, y] of path) points.push([x - grow, y - grow], [x + grow, y + grow])
        path = []; break
      }
      case 'f': case 'F': case 'f*': points.push(...path); path = []; break
      case 'n': path = []; break
      case 'J': case 'j': case 'M': case 'd': case 'ri': case 'i':
      case 'g': case 'G': case 'rg': case 'RG': case 'k': case 'K': case 'cs': case 'CS': case 'sc': case 'SC': case 'scn': case 'SCN': break
      default: fallback('type3-geometry', msg('redaction.type3.glyphUses', t.raw))
    }
  }
  return { paint: points.length ? boundsOf(points) : undefined, declared }
}
const inside = (inner: Box, outer: Box, tolerance = 0.5) => inner.x0 >= outer.x0 - tolerance && inner.y0 >= outer.y0 - tolerance && inner.x1 <= outer.x1 + tolerance && inner.y1 <= outer.y1 + tolerance

function type3Font(dict: PDFDict): RemovalFont {
  const matrix = numbers(dict, 'FontMatrix')
  if (!matrix || matrix.length !== 6 || !matrix.every(Number.isFinite) || matrix[1] !== 0 || !matrix[0] || !(matrix[0] * matrix[3] - matrix[1] * matrix[2])) fallback('type3-geometry', msg('redaction.type3.fontmatrixType3FontNotSupported'))
  const b = numbers(dict, 'FontBBox')
  if (!b || b.length !== 4 || !b.every(Number.isFinite) || Math.min(b[0], b[2]) === Math.max(b[0], b[2]) || Math.min(b[1], b[3]) === Math.max(b[1], b[3])) return fallback('type3-geometry', msg('redaction.type3.fontGivesNoGlyphBox'))
  const bbox: Box = { x0: Math.min(b[0], b[2]), y0: Math.min(b[1], b[3]), x1: Math.max(b[0], b[2]), y1: Math.max(b[1], b[3]) }
  const names = glyphNames(dict, undefined), widths = numbers(dict, 'Widths'), first = numberOf(dict.lookup(name('FirstChar'))) ?? 0
  const procs = dict.lookup(name('CharProcs'))
  const ys = [bbox.y0, bbox.y1].flatMap(y => [bbox.x0 * matrix![1] + y * matrix![3], bbox.x1 * matrix![1] + y * matrix![3]])
  const checked = new Set<number>()
  const width = (code: number) => { const w = widths && code >= first && code < first + widths.length ? widths[code - first] : undefined; return w !== undefined && Number.isFinite(w) ? w * matrix![0] : undefined }
  return {
    ascent: Math.max(0, ...ys), descent: Math.min(0, ...ys),
    split: singleBytes,
    advance: width,
    boxWidth: code => width(code) ?? 0,
    type3: {
      matrix: matrix as unknown as Matrix, bbox,
      check(code) {
        if (checked.has(code)) return
        const glyph = names[code], proc = glyph && procs instanceof PDFDict ? procs.lookup(name(glyph)) : undefined
        if (proc !== undefined && !(proc instanceof PDFRawStream)) fallback('type3-geometry', msg('redaction.type3.glyphNotDataStream'))
        if (proc instanceof PDFRawStream) {
          let bounds: ReturnType<typeof procedureBounds>
          try { bounds = procedureBounds(proc) } catch (error) { if (error instanceof Fallback) throw error; fallback('type3-geometry', msg('redaction.type3.glyphCannotRead')) }
          const { paint, declared } = bounds
          if (paint && (!inside(paint, bbox) || (declared && !inside(paint, declared)))) fallback('type3-geometry', msg('redaction.type3.glyphPaintsOutsideBox'))
        }
        checked.add(code)
      },
    },
  }
}

/** Reads fonts once per dictionary; a font the remover cannot measure sends the page to the fallback when it is used. */
export class RemovalFonts {
  private cache = new Map<PDFDict, RemovalFont | Error>()
  private descriptions: (() => void)[] = []
  /** Writes what the fonts read so far left out of the file; once the pages are planned. */
  describe() { for (const write of this.descriptions.splice(0)) write() }
  get(dict: PDFDict): RemovalFont {
    let font = this.cache.get(dict)
    if (!font) {
      const subtype = nameOf(dict.lookup(name('Subtype')))
      try {
        font = subtype === 'Type0' ? type0Font(dict) : subtype === 'Type3' ? type3Font(dict) : subtype === 'Type1' || subtype === 'MMType1' || subtype === 'TrueType' ? simpleFont(dict, write => this.descriptions.push(write)) : fallback('unknown-operator', msg('redaction.font.unknownFontType'))
      } catch (error) { font = error instanceof Error ? error : new Error(String(error)) }
      this.cache.set(dict, font)
    }
    if (font instanceof Error) throw font
    return font
  }
}
