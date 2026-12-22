/** What the verifier needs to know about a font: how shown bytes split into codes, glyph boxes, Type3 procedures. */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, StandardFontEmbedder, StandardFonts, type PDFObject } from 'pdf-lib'
import { MAC_ROMAN_ENCODING, STANDARD_ENCODING, WIN_ANSI_ENCODING, glyphNameUnicode } from '../sourceText/fontTables'
import { parseCMap, splitCodes, type ParsedCMap } from './cmap'
import type { Matrix } from './geometry'
import { decodeStream, latin1, VerifyError } from './streams'
import { msg, type Msg } from '../../i18n'

export interface FontInfo {
  dict: PDFDict
  label: string
  kind: 'simple' | 'type0' | 'type3'
  /** Set when text in this font cannot be measured; showing text with it fails closed. */
  problem?: Msg
  split(bytes: Uint8Array): { code: number; length: number }[]
  /** Horizontal displacement per unit font size (text space). */
  width(code: number): number
  /** Glyph box height per unit font size (text space). */
  ascent: number
  descent: number
  /** Fonts that write downwards: displacement `w1` and the glyph origin (`vx`, `vy`) seen from the text position's glyph space, per unit font size. */
  vertical?(code: number): { w1: number; vx: number; vy: number }
  cid(code: number): number
  unicode(code: number): string | undefined
  type3?: { matrix: Matrix; procs: Map<number, PDFRawStream>; resources?: PDFDict }
}

const name = (key: string) => PDFName.of(key)
export const nameOf = (value: PDFObject | undefined) => value instanceof PDFName ? value.decodeText() : undefined
export const numberOf = (value: PDFObject | undefined) => value instanceof PDFNumber ? value.asNumber() : undefined
export const numbers = (dict: PDFDict, key: string) => { const v = dict.lookup(name(key)); return v instanceof PDFArray ? v.asArray().map(x => numberOf(dict.context.lookup(x)) ?? NaN) : undefined }
const BASE_ENCODINGS: Record<string, readonly string[]> = { WinAnsiEncoding: WIN_ANSI_ENCODING, MacRomanEncoding: MAC_ROMAN_ENCODING, StandardEncoding: STANDARD_ENCODING }
const STANDARD = new Map<string, StandardFonts>([
  ...Object.values(StandardFonts).map(v => [v as string, v] as [string, StandardFonts]),
  ['Arial', StandardFonts.Helvetica], ['Arial,Bold', StandardFonts.HelveticaBold], ['Arial,Italic', StandardFonts.HelveticaOblique], ['Arial,BoldItalic', StandardFonts.HelveticaBoldOblique],
  ['TimesNewRoman', StandardFonts.TimesRoman], ['TimesNewRoman,Bold', StandardFonts.TimesRomanBold], ['TimesNewRoman,Italic', StandardFonts.TimesRomanItalic], ['TimesNewRoman,BoldItalic', StandardFonts.TimesRomanBoldItalic],
  ['CourierNew', StandardFonts.Courier], ['CourierNew,Bold', StandardFonts.CourierBold], ['CourierNew,Italic', StandardFonts.CourierOblique], ['CourierNew,BoldItalic', StandardFonts.CourierBoldOblique],
])
type StandardName = Parameters<typeof StandardFontEmbedder.for>[0]
const metricsOf = (standard: StandardFonts) => StandardFontEmbedder.for(standard as unknown as StandardName)
function standardFont(dict: PDFDict) { const base = nameOf(dict.lookup(name('BaseFont'))); return base ? STANDARD.get(base.replace(/^[A-Z]{6}\+/, '')) : undefined }
export const descriptorOf = (dict: PDFDict) => { const d = dict.lookup(name('FontDescriptor')); return d instanceof PDFDict ? d : undefined }
const embedded = (dict: PDFDict) => ['FontFile', 'FontFile2', 'FontFile3'].some(key => descriptorOf(dict)?.has(name(key)))
const builtinNames = (standard: StandardFonts) => {
  const encoding = metricsOf(standard).encoding, names: string[] = []
  for (const point of encoding.supportedCodePoints) { const glyph = encoding.encodeUnicodeCodePoint(point); names[glyph.code] = glyph.name }
  return names
}

/** Code → glyph name of a simple font, as far as the PDF says it (base encoding + Differences); `undefined` when it would come from the font program. */
export function simpleEncoding(dict: PDFDict): { names: (string | undefined)[]; differences: Map<number, string>; complete: boolean } {
  const encoding = dict.lookup(name('Encoding')), standard = standardFont(dict)
  const differences = new Map<number, string>()
  let base: readonly string[] | undefined
  const baseName = encoding instanceof PDFDict ? nameOf(encoding.lookup(name('BaseEncoding'))) : nameOf(encoding)
  if (baseName && BASE_ENCODINGS[baseName]) base = BASE_ENCODINGS[baseName]
  else if (!embedded(dict) || standard) base = standard === StandardFonts.Symbol || standard === StandardFonts.ZapfDingbats ? builtinNames(standard) : STANDARD_ENCODING
  if (encoding instanceof PDFDict) {
    const diffs = encoding.lookup(name('Differences'))
    if (diffs instanceof PDFArray) {
      let code = 0
      for (const item of diffs.asArray()) { const v = dict.context.lookup(item); if (v instanceof PDFNumber) code = v.asNumber(); else if (v instanceof PDFName) differences.set(code++, v.decodeText()) }
    }
  }
  const names: (string | undefined)[] = []
  for (let code = 0; code < 256; code++) names[code] = differences.get(code) ?? base?.[code]
  return { names, differences, complete: !!base }
}

export function readCMapStream(value: PDFObject | undefined): ParsedCMap | undefined {
  if (!(value instanceof PDFRawStream)) return undefined
  const decoded = decodeStream(value, 4 * 1024 * 1024)
  if (decoded.imageFilter) throw new VerifyError(msg('redaction.cmap.encodedInvalidly'))
  return parseCMap(latin1(decoded.bytes))
}
function heights(dict: PDFDict, standard: StandardFonts | undefined, scale = 1 / 1000) {
  const descriptor = descriptorOf(dict)
  const ascent = descriptor && numberOf(descriptor.lookup(name('Ascent'))), descent = descriptor && numberOf(descriptor.lookup(name('Descent')))
  if (ascent !== undefined && descent !== undefined && (ascent > 0 || descent < 0)) return { ascent: Math.max(ascent, descent) * scale, descent: Math.min(ascent, descent, 0) * scale }
  const bbox = (descriptor && numbers(descriptor, 'FontBBox')) ?? numbers(dict, 'FontBBox')
  if (bbox && bbox.length === 4 && bbox.every(Number.isFinite) && (bbox[1] || bbox[3])) return { ascent: Math.max(bbox[1], bbox[3], 0) * scale, descent: Math.min(bbox[1], bbox[3], 0) * scale }
  if (standard) { const font = metricsOf(standard).font; return { ascent: Number(font.Ascender) * scale, descent: Math.min(0, Number(font.Descender)) * scale } }
  return { ascent: 1, descent: -0.25 }
}

function simpleFont(dict: PDFDict, label: string): FontInfo {
  const standard = standardFont(dict), encoding = simpleEncoding(dict)
  const widths = numbers(dict, 'Widths'), first = numberOf(dict.lookup(name('FirstChar'))) ?? 0
  const descriptor = descriptorOf(dict), missing = descriptor && numberOf(descriptor.lookup(name('MissingWidth')))
  const metrics = standard ? metricsOf(standard).font : undefined
  const bbox = (descriptor && numbers(descriptor, 'FontBBox')) ?? (metrics ? [...metrics.FontBBox] : undefined)
  const widest = bbox && bbox.length === 4 && bbox[2] - bbox[0] > 0 ? bbox[2] - bbox[0] : 1000
  const toUnicode = readCMapStream(dict.lookup(name('ToUnicode')))
  return {
    dict, label, kind: 'simple', ...heights(dict, standard),
    split: bytes => Array.from(bytes, code => ({ code, length: 1 })),
    width(code) {
      const w = widths && code >= first && code < first + widths.length ? widths[code - first] : undefined
      if (w !== undefined && Number.isFinite(w)) return w / 1000
      if (missing !== undefined) return missing / 1000
      const glyph = encoding.names[code]
      if (metrics && glyph) { const w = Number(metrics.getWidthOfGlyph(glyph)); return Number.isFinite(w) ? w / 1000 : widest / 1000 }
      return widest / 1000
    },
    cid: code => code,
    unicode(code) { const fromMap = toUnicode?.unicode.get(code); if (fromMap !== undefined) return fromMap; const glyph = encoding.names[code]; return glyph ? glyphNameUnicode(glyph) : undefined },
  }
}

function type0Font(dict: PDFDict, label: string): FontInfo {
  const kids = dict.lookup(name('DescendantFonts')), kid = kids instanceof PDFArray ? dict.context.lookup(kids.get(0)) : undefined
  if (!(kid instanceof PDFDict)) throw new VerifyError(msg('redaction.font.hasNoDescendantFont', label))
  const encoding = dict.lookup(name('Encoding'))
  let cmap: ParsedCMap | undefined
  const encodingName = nameOf(encoding)
  if (encodingName !== 'Identity-H' && encodingName !== 'Identity-V') {
    cmap = readCMapStream(encoding)
    if (!cmap || !cmap.codespace.length) throw new VerifyError(msg('redaction.font.usesUnsupportedCmap', label))
    if (encoding instanceof PDFRawStream && encoding.dict.lookup(name('WMode')) instanceof PDFNumber && (encoding.dict.lookup(name('WMode')) as PDFNumber).asNumber() === 1) throw new VerifyError(msg('redaction.font.writesVertically', label))
  }
  const ranges = cmap?.codespace ?? [{ bytes: 2, low: 0, high: 0xffff }]
  const widths = new Map<number, number>(), ranged: { low: number; high: number; w: number }[] = []
  const w = kid.lookup(name('W'))
  if (w instanceof PDFArray) {
    const items = w.asArray().map(x => kid.context.lookup(x))
    for (let i = 0; i < items.length;) {
      const start = numberOf(items[i]), next = items[i + 1]
      if (start === undefined) throw new VerifyError(msg('redaction.font.hasInvalidWidths', label))
      if (next instanceof PDFArray) { next.asArray().forEach((v, k) => widths.set(start + k, numberOf(kid.context.lookup(v)) ?? 0)); i += 2 }
      else { const end = numberOf(next), value = numberOf(items[i + 2]); if (end === undefined || value === undefined) throw new VerifyError(msg('redaction.font.hasInvalidWidths', label)); ranged.push({ low: start, high: end, w: value }); i += 3 }
    }
  }
  const dw = numberOf(kid.lookup(name('DW'))) ?? 1000
  const cid = (code: number) => {
    if (!cmap) return code
    if (cmap.usesIdentity && !cmap.cids.length) return code
    for (const r of cmap.cids) if (code >= r.low && code <= r.high) return r.cid + code - r.low
    return 0
  }
  const toUnicode = readCMapStream(dict.lookup(name('ToUnicode')))
  const widthOf = (c: number) => (widths.get(c) ?? ranged.find(r => c >= r.low && c <= r.high)?.w ?? dw) / 1000
  return {
    dict, label, kind: 'type0', ...heights(kid, undefined),
    split: bytes => splitCodes(bytes, ranges),
    width: code => widthOf(cid(code)),
    ...(encodingName === 'Identity-V' ? { vertical: verticalMetrics(kid, label, widthOf) } : {}),
    cid, unicode: code => toUnicode?.unicode.get(code),
  }
}

/** `DW2` and `W2` of a CID font: entries are `c [w1 vx vy …]` or `first last w1 vx vy`. */
function verticalMetrics(kid: PDFDict, label: string, widthOf: (cid: number) => number) {
  const bad = () => new VerifyError(msg('redaction.font.hasInvalidWidths', label)), ranges: { first: number; last: number; m: number[] }[] = []
  const standard = kid.lookup(name('DW2')) === undefined ? [880, -1000] : numbers(kid, 'DW2') ?? []
  if (standard.length !== 2 || standard.some(v => !Number.isFinite(v))) throw bad()
  const raw = kid.lookup(name('W2'))
  if (raw !== undefined && !(raw instanceof PDFArray)) throw bad()
  const queue = raw ? raw.asArray().map(v => kid.context.lookup(v)) : []
  while (queue.length) {
    const first = numberOf(queue.shift()), second = queue.shift()
    const flat = second instanceof PDFArray ? second.asArray().map(v => numberOf(kid.context.lookup(v)) ?? NaN) : queue.splice(0, 3).map(v => numberOf(v) ?? NaN)
    const last = second instanceof PDFArray ? undefined : numberOf(second)
    if (first === undefined || flat.length % 3 || !flat.length && last !== undefined || flat.some(v => !Number.isFinite(v)) || last === undefined && !(second instanceof PDFArray)) throw bad()
    for (let k = 0; k < flat.length; k += 3) ranges.push({ first: first + k / 3, last: last ?? first + k / 3, m: flat.slice(k, k + 3) })
  }
  // Readers may take the first or the last entry for a glyph named twice: not measurable.
  const sorted = [...ranges].sort((a, b) => a.first - b.first)
  if (sorted.some((r, k) => k > 0 && r.first <= sorted[k - 1].last)) throw bad()
  return (code: number) => {
    const m = ranges.find(r => code >= r.first && code <= r.last)?.m
    return m ? { w1: m[0] / 1000, vx: m[1] / 1000, vy: m[2] / 1000 } : { w1: standard[1] / 1000, vx: widthOf(code) / 2, vy: standard[0] / 1000 }
  }
}

function type3Font(dict: PDFDict, label: string): FontInfo {
  const matrix = numbers(dict, 'FontMatrix') ?? [0.001, 0, 0, 0.001, 0, 0]
  if (matrix.length !== 6 || !matrix.every(Number.isFinite)) throw new VerifyError(msg('redaction.font.hasInvalidFontmatrix', label))
  const encoding = simpleEncoding(dict), widths = numbers(dict, 'Widths') ?? [], first = numberOf(dict.lookup(name('FirstChar'))) ?? 0
  const procsDict = dict.lookup(name('CharProcs')), procs = new Map<number, PDFRawStream>()
  if (procsDict instanceof PDFDict) for (let code = 0; code < 256; code++) { const glyph = encoding.names[code]; const proc = glyph ? procsDict.lookup(name(glyph)) : undefined; if (proc instanceof PDFRawStream) procs.set(code, proc) }
  const bbox = numbers(dict, 'FontBBox') ?? [0, 0, 0, 0]
  const ys = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]].map(([x, y]) => x * matrix[1] + y * matrix[3])
  const resources = dict.lookup(name('Resources'))
  const toUnicode = readCMapStream(dict.lookup(name('ToUnicode')))
  return {
    dict, label, kind: 'type3', ascent: Math.max(0, ...ys), descent: Math.min(0, ...ys),
    split: bytes => Array.from(bytes, code => ({ code, length: 1 })),
    width: code => (widths[code - first] ?? 0) * matrix[0],
    cid: code => code,
    unicode(code) { const fromMap = toUnicode?.unicode.get(code); if (fromMap !== undefined) return fromMap; const glyph = encoding.names[code]; return glyph ? glyphNameUnicode(glyph) : undefined },
    type3: { matrix: matrix as unknown as Matrix, procs, resources: resources instanceof PDFDict ? resources : undefined },
  }
}

export function fontLabel(dict: PDFDict) { return nameOf(dict.lookup(name('BaseFont'))) ?? nameOf(dict.lookup(name('Name'))) ?? nameOf(dict.lookup(name('Subtype'))) ?? 'Schrift' }
/** Font info, cached per font dictionary; problems are kept on the info instead of thrown. */
export class FontRegistry {
  private cache = new Map<PDFDict, FontInfo>()
  get(dict: PDFDict): FontInfo {
    const known = this.cache.get(dict)
    if (known) return known
    const label = fontLabel(dict), subtype = nameOf(dict.lookup(name('Subtype')))
    let info: FontInfo
    try {
      info = subtype === 'Type0' ? type0Font(dict, label) : subtype === 'Type3' ? type3Font(dict, label) : subtype === 'Type1' || subtype === 'TrueType' || subtype === 'MMType1' ? simpleFont(dict, label) : unreadable(dict, label, msg('redaction.font.hasUnknownType', label))
    } catch (error) {
      info = unreadable(dict, label, error instanceof VerifyError ? error.msg : msg('redaction.font.cannotRead', label))
    }
    this.cache.set(dict, info)
    return info
  }
  known() { return [...this.cache.values()] }
}
function unreadable(dict: PDFDict, label: string, problem: Msg): FontInfo {
  return { dict, label, kind: 'simple', problem, ascent: 1, descent: -0.25, split: () => [], width: () => 1, cid: c => c, unicode: () => undefined }
}
