/**
 * Font programs as the verifier reads them (T26.1, sharpened in T26.2b): its own
 * readers for sfnt (glyf, cmap, post), CFF and Type1, independent of the cleaner.
 * They answer what the font check asks: which glyphs draw something, what a glyph
 * draws with (composites, seac, subroutines), and which names and codes the
 * program itself gives its glyphs.
 */
import { STANDARD_ENCODING } from '../sourceText/fontTables'
import { CFF_STANDARD_STRINGS } from './cffStandardStrings'
import { latin1, VerifyError } from './streams'
import { msg, type Msg } from '../../i18n'

const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const fail = (message: Msg): never => { throw new VerifyError(message) }

// ---------- sfnt ----------
export interface SfntFont { tables: Map<string, Uint8Array> }
export function readSfntTables(bytes: Uint8Array): SfntFont {
  if (bytes.length < 12) fail(msg('redaction.program.tooShort'))
  const view = dv(bytes), version = view.getUint32(0)
  if (![0x00010000, 0x74727565, 0x4f54544f].includes(version)) fail(msg('redaction.program.notTruetypeOpentype'))
  const count = view.getUint16(4), tables = new Map<string, Uint8Array>()
  if (12 + count * 16 > bytes.length) fail(msg('redaction.program.damaged'))
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16, tag = String.fromCharCode(...bytes.subarray(at, at + 4)), offset = view.getUint32(at + 8), length = view.getUint32(at + 12)
    if (offset + length > bytes.length) fail(msg('redaction.program.tableExtendsBeyondFontProgram', tag))
    tables.set(tag, bytes.subarray(offset, offset + length))
  }
  return { tables }
}
/** TrueType glyphs: which have an outline, and which glyphs each composite uses. */
export function trueTypeGlyphs(font: SfntFont) {
  const head = font.tables.get('head'), maxp = font.tables.get('maxp'), loca = font.tables.get('loca'), glyf = font.tables.get('glyf')
  if (!head || !maxp || !loca || !glyf || head.length < 54 || maxp.length < 6) return fail(msg('redaction.program.truetypeFontWithoutGlyfLoca'))
  const long = dv(head).getInt16(50) === 1, count = dv(maxp).getUint16(4), l = dv(loca)
  if (loca.length < (count + 1) * (long ? 4 : 2)) fail(msg('redaction.program.truetypeFontLocaTooShort'))
  const offset = (g: number) => long ? l.getUint32(g * 4) : l.getUint16(g * 2) * 2
  const outline = new Set<number>(), parts = new Map<number, number[]>(), g = dv(glyf)
  for (let gid = 0; gid < count; gid++) {
    const start = offset(gid), end = offset(gid + 1)
    if (end < start || end > glyf.length) fail(msg('redaction.program.truetypeFontLocaPointsOutsideGlyf'))
    if (end - start < 10) continue
    const contours = g.getInt16(start)
    if (contours === 0) continue
    outline.add(gid)
    if (contours > 0) continue
    const used: number[] = []
    let at = start + 10, flags: number
    do {
      if (at + 4 > end) fail(msg('redaction.program.truetypeFontCompositeGlyphDamaged'))
      flags = g.getUint16(at); used.push(g.getUint16(at + 2)); at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0)
    } while (flags & 0x20)
    parts.set(gid, used)
  }
  return { count, outline, parts }
}
/** Every (code, glyph) pair of every cmap subtable the verifier can read; other formats fail closed. */
export function cmapPairs(font: SfntFont): [number, number][][] {
  const data = font.tables.get('cmap')
  if (!data) return []
  const v = dv(data), tables: [number, number][][] = []
  try {
    for (let t = 0; t < v.getUint16(2); t++) {
      const at = v.getUint32(8 + 8 * t), format = v.getUint16(at), pairs: [number, number][] = []
      if (format === 0) for (let c = 0; c < 256; c++) pairs.push([c, data[at + 6 + c]])
      else if (format === 6) for (let i = 0; i < v.getUint16(at + 8); i++) pairs.push([v.getUint16(at + 6) + i, v.getUint16(at + 10 + 2 * i)])
      else if (format === 12) for (let i = 0; i < v.getUint32(at + 12); i++) { const p = at + 16 + 12 * i; for (let c = v.getUint32(p); c <= v.getUint32(p + 4); c++) pairs.push([c, v.getUint32(p + 8) + c - v.getUint32(p)]) }
      else if (format === 4) {
        const segs = v.getUint16(at + 6) >> 1
        for (let s = 0; s < segs; s++) {
          const end = v.getUint16(at + 14 + 2 * s), start = v.getUint16(at + 16 + 2 * segs + 2 * s), delta = v.getInt16(at + 16 + 4 * segs + 2 * s), rangeAt = at + 16 + 6 * segs + 2 * s, range = v.getUint16(rangeAt)
          for (let c = start; c <= end && c < 0xffff; c++) {
            const raw = range ? v.getUint16(rangeAt + range + 2 * (c - start)) : c
            pairs.push([c, raw === 0 && range ? 0 : (raw + delta) & 0xffff])
          }
        }
      } else if (format !== 14) fail(msg('redaction.program.checkCannotReadCmapInFormat', format))
      tables.push(pairs.filter(([, gid]) => gid !== 0))
    }
  } catch (error) { if (error instanceof RangeError) fail(msg('redaction.program.cmapDamaged')); throw error }
  return tables
}
const MAC = '.notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde'.split(' ')
/** Glyph names from a post table of format 2 (others give none); a name index ≥ 258 is a custom name. */
export function postGlyphNames(font: SfntFont): (string | undefined)[] {
  const data = font.tables.get('post')
  if (!data || data.length < 34) return []
  const v = dv(data), version = v.getUint32(0)
  if (version === 0x00010000) return MAC
  if (version !== 0x00020000) return []
  const count = v.getUint16(32), custom: string[] = []
  for (let at = 34 + 2 * count; at < data.length; at += 1 + data[at]) custom.push(latin1(data.subarray(at + 1, at + 1 + data[at])))
  return Array.from({ length: count }, (_, g) => { const i = v.getUint16(34 + 2 * g); return i < 258 ? (MAC[i] ?? `mac${i}`) : custom[i - 258] ?? `?${i}` })
}

// ---------- CFF ----------
export interface CffFont {
  cid: boolean
  charstrings: Uint8Array[]
  charset: number[]
  gsubrs: Uint8Array[]
  subrs: Uint8Array[][]
  fdOf(gid: number): number
  ownEncoding?: { codes: Map<number, number>; supplements: [number, number][] }
  standardEncoding: boolean
  /** SIDs the Top and font DICTs name (font information, ROS, font names). */
  dictSids: Set<number>
}
const SID_OPS = new Set([0, 1, 2, 3, 4, 1200, 1221, 1222, 1238])
function dictSids(dicts: Map<number, number[]>[]) {
  const out = new Set<number>()
  for (const d of dicts) for (const [op, values] of d) {
    if (SID_OPS.has(op)) values.forEach(v => out.add(v))
    else if (op === 1230) values.slice(0, 2).forEach(v => out.add(v))
    else if (op === 1223) { let sum = 0; for (const v of values) out.add(sum += v) }
  }
  return out
}
/** The strings of a CFF's String INDEX (SID 391 onwards). */
export const cffStrings = (font: CffFont) => (font as unknown as { strings: Uint8Array[] }).strings
function index(data: Uint8Array, at: number) {
  const count = (data[at] << 8) | data[at + 1]
  if (!count) return { items: [] as Uint8Array[], end: at + 2 }
  const size = data[at + 2], read = (i: number) => { let v = 0; for (let k = 0; k < size; k++) v = v * 256 + data[at + 3 + i * size + k]; return v }
  const base = at + 2 + (count + 1) * size, items: Uint8Array[] = []
  for (let i = 0; i < count; i++) { const s = base + read(i), e = base + read(i + 1); if (e < s || e > data.length) fail(msg('redaction.cff.indexDamaged')); items.push(data.subarray(s, e)) }
  return { items, end: base + read(count) }
}
function dict(data: Uint8Array) {
  const out = new Map<number, number[]>()
  let ops: number[] = []
  for (let i = 0; i < data.length;) {
    const b = data[i]
    if (b <= 21) { out.set(b === 12 ? 1200 + data[i + 1] : b, ops); ops = []; i += b === 12 ? 2 : 1 }
    else if (b === 28) { ops.push(dv(data).getInt16(i + 1)); i += 3 }
    else if (b === 29) { ops.push(dv(data).getInt32(i + 1)); i += 5 }
    else if (b === 30) { i++; while (i < data.length && (data[i] & 15) !== 15 && (data[i] >> 4) !== 15) i++; i++; ops.push(0) }
    else if (b >= 32 && b <= 246) { ops.push(b - 139); i++ }
    else if (b >= 247 && b <= 250) { ops.push((b - 247) * 256 + data[i + 1] + 108); i += 2 }
    else if (b >= 251 && b <= 254) { ops.push(-(b - 251) * 256 - data[i + 1] - 108); i += 2 }
    else fail(msg('redaction.cff.dictDamaged'))
  }
  return out
}
export function readCffFont(data: Uint8Array): CffFont {
  try {
    if (data[0] !== 1) fail(msg('redaction.cff.checkCanOnlyReadCffVersion'))
    const names = index(data, data[2]), tops = index(data, names.end), strings = index(data, tops.end), g = index(data, strings.end)
    const top = dict(tops.items[0] ?? fail(msg('redaction.cff.withoutTopDict')))
    const charstrings = index(data, (top.get(17) ?? fail(msg('redaction.cff.withoutCharstrings')))[0]).items, count = charstrings.length, cid = top.has(1230)
    const charset = [0], at = top.get(15)?.[0] ?? 0
    if (at === 0) for (let i = 1; i < count; i++) charset.push(i)
    else if (at <= 2) fail(msg('redaction.cff.checkCannotReadExpertCharsets'))
    else for (let p = at + 1; charset.length < count;) {
      const first = (data[p] << 8) | data[p + 1]
      if (data[at] === 0) { charset.push(first); p += 2 }
      else { const left = data[at] === 1 ? data[p + 2] : (data[p + 2] << 8) | data[p + 3]; for (let k = 0; k <= left; k++) charset.push(first + k); p += data[at] === 1 ? 3 : 4 }
      if (p > data.length) fail(msg('redaction.cff.charsetDamaged'))
    }
    charset.length = count
    const privateSubrs = (entry: number[] | undefined) => { if (!entry) return []; const priv = dict(data.subarray(entry[1], entry[1] + entry[0])), s = priv.get(19); return s ? index(data, entry[1] + s[0]).items : [] }
    let subrs: Uint8Array[][], fdOf: (gid: number) => number = () => 0, fds: Map<number, number[]>[] = []
    if (cid) {
      fds = index(data, (top.get(1236) ?? fail(msg('redaction.cff.cidKeyedCffWithoutFdarray')))[0]).items.map(dict)
      const sel = (top.get(1237) ?? fail(msg('redaction.cff.cidKeyedCffWithoutFdselect')))[0]
      subrs = fds.map(fd => privateSubrs(fd.get(18)))
      if (data[sel] === 0) fdOf = gid => data[sel + 1 + gid]
      else if (data[sel] === 3) fdOf = gid => { const n = (data[sel + 1] << 8) | data[sel + 2]; let fd = 0; for (let r = 0; r < n; r++) { const p = sel + 3 + 3 * r; if (((data[p] << 8) | data[p + 1]) <= gid) fd = data[p + 2] } return fd }
      else fail(msg('redaction.cff.checkCannotReadFdselect'))
    } else subrs = [privateSubrs(top.get(18))]
    const encAt = cid ? 0 : top.get(16)?.[0] ?? 0
    let ownEncoding: CffFont['ownEncoding']
    if (encAt > 1) {
      const codes = new Map<number, number>(), supplements: [number, number][] = [], format = data[encAt] & 0x7f
      let p = encAt + 1
      if (format === 0) { const n = data[p++]; for (let gid = 1; gid <= n; gid++) codes.set(gid, data[p++]) }
      else if (format === 1) { const n = data[p++]; let gid = 1; for (let r = 0; r < n; r++, p += 2) for (let k = 0; k <= data[p + 1]; k++) codes.set(gid++, data[p] + k) }
      else fail(msg('redaction.cff.checkCannotReadCffEncoding'))
      if (data[encAt] & 0x80) for (let n = data[p++], s = 0; s < n; s++, p += 3) supplements.push([data[p], (data[p + 1] << 8) | data[p + 2]])
      ownEncoding = { codes, supplements }
    }
    const font: CffFont = { cid, charstrings, charset, gsubrs: g.items, subrs, fdOf, ownEncoding, standardEncoding: !cid && encAt === 0, dictSids: dictSids([top, ...fds]) }
    Object.defineProperty(font, 'strings', { value: strings.items })
    return font
  } catch (error) { if (error instanceof RangeError || error instanceof TypeError) fail(msg('redaction.cff.programDamaged')); throw error }
}
export function cffGlyphName(font: CffFont, gid: number): string | undefined {
  const sid = font.charset[gid]
  if (sid === undefined || font.cid) return undefined
  if (sid < CFF_STANDARD_STRINGS.length) return CFF_STANDARD_STRINGS[sid]
  const s = (font as unknown as { strings: Uint8Array[] }).strings[sid - CFF_STANDARD_STRINGS.length]
  return s ? latin1(s) : undefined
}
export const cffGidOfName = (font: CffFont, glyph: string) => { for (let g = 1; g < font.charset.length; g++) if (cffGlyphName(font, g) === glyph) return g; return undefined }
/** Glyphs a code reaches through the font's own encoding (standard, or its table and supplements). */
export function cffEncodedGlyph(font: CffFont, code: number): number | undefined {
  if (font.standardEncoding) { const n = STANDARD_ENCODING[code]; return n && n !== '.notdef' ? cffGidOfName(font, n) : undefined }
  for (const [gid, c] of font.ownEncoding?.codes ?? []) if (c === code) return gid
  const sup = font.ownEncoding?.supplements.find(([c]) => c === code)
  if (sup) { const g = font.charset.indexOf(sup[1]); return g > 0 ? g : undefined }
  return undefined
}
const bias = (n: number) => n < 1240 ? 107 : n < 33900 ? 1131 : 32768
const DRAW2 = new Set([5, 6, 7, 8, 24, 25, 26, 27, 30, 31])
/** Interprets a Type 2 charstring for structure: does it draw, which subroutines it reaches, seac parts. */
export function cffGlyph(font: CffFont, gid: number) {
  const local = font.subrs[font.fdOf(gid)] ?? [], subrs = new Set<number>(), gsubrs = new Set<number>()
  let draws = false, seac: [number, number] | undefined, stems = 0, done = false
  const stack: number[] = []
  const step = (cs: Uint8Array, depth: number): void => {
    if (depth > 10) fail(msg('redaction.cff.charstringNestedTooDeeply'))
    let i = 0
    while (i < cs.length && !done) {
      const b = cs[i++]
      if (b === 28) { stack.push(dv(cs).getInt16(i)); i += 2 }
      else if (b >= 32 && b <= 246) stack.push(b - 139)
      else if (b >= 247 && b <= 250) stack.push((b - 247) * 256 + cs[i++] + 108)
      else if (b >= 251 && b <= 254) stack.push(-(b - 251) * 256 - cs[i++] - 108)
      else if (b === 255) { stack.push(dv(cs).getInt32(i) / 65536); i += 4 }
      else if (b === 10 || b === 29) {
        const list = b === 10 ? local : font.gsubrs, n = (stack.pop() ?? NaN) + bias(list.length)
        if (!(n >= 0 && n < list.length && Number.isInteger(n))) fail(msg('redaction.cff.charstringCallsMissingSubroutine'))
        ;(b === 10 ? subrs : gsubrs).add(n); step(list[n], depth + 1)
      } else if (b === 11) return
      else if (b === 14) { if (stack.length >= 4) { seac = [stack[stack.length - 2], stack[stack.length - 1]]; draws = true } done = true }
      else if (b === 1 || b === 3 || b === 18 || b === 23) { stems += stack.length >> 1; stack.length = 0 }
      else if (b === 19 || b === 20) { stems += stack.length >> 1; stack.length = 0; i += (stems + 7) >> 3 }
      else if (b === 12) { const x = cs[i++]; if (x >= 34 && x <= 37) draws = true; else if (x !== 0) fail(msg('redaction.cff.charstringUses12', x)); stack.length = 0 }
      else if (DRAW2.has(b)) { draws = true; stack.length = 0 }
      else if (b === 4 || b === 21 || b === 22) stack.length = 0
      else fail(msg('redaction.cff.charstringContainsOperator', b))
    }
  }
  step(font.charstrings[gid], 0)
  return { draws, subrs, gsubrs, seac }
}

// ---------- Type1 ----------
export interface Type1Font { charStrings: Map<string, Uint8Array>; subrs: Uint8Array[]; encoding: Map<number, string>; standardEncoding: boolean }
const unlock = (data: Uint8Array, r: number, skip: number) => { const out: number[] = []; data.forEach((c, i) => { if (i >= skip) out.push(c ^ (r >> 8)); r = ((c + r) * 52845 + 22719) & 0xffff }); return Uint8Array.from(out) }
export function readType1Font(bytes: Uint8Array): Type1Font {
  const all = latin1(bytes), start = /currentfile\s+eexec(\r\n|\r|\n|\s)/.exec(all)
  if (!/^%!(PS-AdobeFont|FontType1)/.test(all) || !start) return fail(msg('redaction.type1.programDamagedShort'))
  const clear = all.slice(0, start.index + start[0].length)
  let body = bytes.subarray(clear.length)
  const zeros = /0{64}/.exec(latin1(body))
  if (zeros) body = body.subarray(0, zeros.index)
  if (body.length >= 4 && /^[\da-fA-F]{4}$/.test(latin1(body.subarray(0, 4)))) { const hex = latin1(body).replace(/[^\da-fA-F]/g, ''); body = Uint8Array.from({ length: hex.length >> 1 }, (_, i) => parseInt(hex.substr(2 * i, 2), 16)) }
  const text = latin1(unlock(body, 55665, 4)), lenIV = Number(/\/lenIV\s+(-?\d+)/.exec(text)?.[1] ?? 4)
  const cs = (s: string) => { const b = Uint8Array.from(s, c => c.charCodeAt(0)); return lenIV < 0 ? b : unlock(b, 4330, lenIV) }
  const subrs: Uint8Array[] = [], charStrings = new Map<string, Uint8Array>()
  const subrHead = /\/Subrs\s+\d+\s+array/.exec(text), csHead = /\/CharStrings\s+\d+\s+dict\s+dup\s+begin/.exec(text)
  if (!csHead) return fail(msg('redaction.type1.programWithoutCharstrings'))
  const walk = (from: number, pattern: RegExp, put: (key: string, data: string) => void) => {
    let p = from
    for (;;) {
      const m = pattern.exec(text.slice(p, p + 200))
      if (!m) return
      const at = p + m.index + m[0].length, n = Number(m[2])
      put(m[1], text.slice(at, at + n)); p = at + n
    }
  }
  if (subrHead) walk(subrHead.index + subrHead[0].length, /^\s*(?:(?:noaccess|readonly)\s+)?(?:NP|ND|\|-|\||put|def)?\s*dup\s+(\d+)\s+(\d+)\s+\S+\s/, (k, d) => { subrs[Number(k)] = cs(d) })
  walk(csHead.index + csHead[0].length, /^\s*(?:(?:noaccess|readonly)\s+)?(?:NP|ND|\|-|\||put|def)?\s*\/([^\s/[\]{}()<>]+)\s+(\d+)\s+\S+\s/, (k, d) => charStrings.set(k, cs(d)))
  const encoding = new Map<number, string>(), standardEncoding = /\/Encoding\s+StandardEncoding\s+def/.test(clear)
  if (standardEncoding) STANDARD_ENCODING.forEach((n, c) => { if (n !== '.notdef') encoding.set(c, n) })
  else for (const m of clear.matchAll(/dup\s+(\d+)\s*\/([^\s/[\]{}()<>]+)\s+put/g)) encoding.set(Number(m[1]), m[2])
  return { charStrings, subrs, encoding, standardEncoding }
}
const DRAW1 = new Set([5, 6, 7, 8, 30, 31])
export function type1Glyph(font: Type1Font, glyph: string) {
  const subrs = new Set<number>(), stack: number[] = [], ps: number[] = []
  let draws = false, seac: [string, string] | undefined, done = false
  const step = (cs: Uint8Array, depth: number): void => {
    if (depth > 10) fail(msg('redaction.type1.charstringNestedTooDeeply'))
    let i = 0
    while (i < cs.length && !done) {
      const b = cs[i++]
      if (b >= 32 && b <= 246) stack.push(b - 139)
      else if (b >= 247 && b <= 250) stack.push((b - 247) * 256 + cs[i++] + 108)
      else if (b >= 251 && b <= 254) stack.push(-(b - 251) * 256 - cs[i++] - 108)
      else if (b === 255) { stack.push(dv(cs).getInt32(i)); i += 4 }
      else if (b === 10) { const n = stack.pop() ?? -1; if (!(n >= 0 && n < font.subrs.length && font.subrs[n])) fail(msg('redaction.type1.charstringCallsMissingSubroutine')); subrs.add(n); step(font.subrs[n], depth + 1) }
      else if (b === 11) return
      else if (b === 14) done = true
      else if (b === 12) {
        const x = cs[i++]
        if (x === 6) { const [bc, ac] = stack.slice(-2); seac = [STANDARD_ENCODING[bc], STANDARD_ENCODING[ac]]; draws = true; done = true }
        else if (x === 12) { const d = stack.pop()!, n = stack.pop()!; stack.push(n / d) }
        else if (x === 16) { const other = stack.pop()!, n = stack.pop()!; ps.push(...stack.splice(stack.length - n, n).reverse()); if (other === 0) draws = true; if (other === 3 && font.subrs[3]) subrs.add(3) }
        else if (x === 17) stack.push(ps.pop() ?? 0)
        else if ([0, 1, 2, 7, 33].includes(x)) stack.length = 0
        else fail(msg('redaction.type1.charstringUses12', x))
      } else if (DRAW1.has(b)) { draws = true; stack.length = 0 }
      else if ([1, 3, 4, 9, 13, 21, 22].includes(b)) stack.length = 0
      else fail(msg('redaction.type1.charstringContainsOperator', b))
    }
  }
  const cs = font.charStrings.get(glyph)
  if (cs) step(cs, 0)
  return { draws, subrs, seac }
}
/** A subroutine that is nothing but `return` holds nothing. */
export const emptySubr = (s: Uint8Array | undefined) => !s || (s.length === 1 && s[0] === 11)
