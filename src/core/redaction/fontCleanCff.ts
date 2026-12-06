/**
 * CFF programs (FontFile3 /Type1C and /CIDFontType0C, the CFF table of OpenType)
 * for the font cleaner (T26.2b): read the font into its parts, replace the
 * charstring of every glyph no shown glyph reaches with `endchar`, empty local and
 * global subroutines only emptied glyphs called, drop the names and codes of
 * emptied glyphs, and write the font again with fresh offsets.
 */
import { STANDARD_ENCODING } from '../sourceText/fontTables'
import { CFF_STANDARD_STRINGS } from './cffStandardStrings'
import { broken, unsupported, type CleanedProgram } from './fontCleanTypes'

export interface CffEntry { op: number; operands: number[]; raw: Uint8Array }
export interface CffPrivate { dict: CffEntry[]; subrs: Uint8Array[] }
export interface Cff {
  header: Uint8Array
  names: Uint8Array[]
  top: CffEntry[]
  strings: Uint8Array[]
  gsubrs: Uint8Array[]
  charstrings: Uint8Array[]
  /** Glyph id → SID (name) or CID; entry 0 is .notdef. */
  charset: number[]
  /** A predefined encoding (0 standard, 1 expert) or the font's own: code per glyph id (0 = none) and supplements. */
  encoding?: number | { codes: number[]; supplements: [number, number][] }
  /** One Private DICT, or one per font DICT of a CID font. */
  privates: CffPrivate[]
  fds?: CffEntry[][]
  fdSelect?: number[]
  cid: boolean
}
const OP = { charset: 15, encoding: 16, charStrings: 17, private: 18, subrs: 19, ros: 1230, charstringType: 1206, syntheticBase: 1220, fdArray: 1236, fdSelect: 1237 }

function readIndex(data: Uint8Array, at: number): { items: Uint8Array[]; end: number } {
  if (at + 2 > data.length) broken('Ein CFF-INDEX ist beschädigt.')
  const count = (data[at] << 8) | data[at + 1]
  if (!count) return { items: [], end: at + 2 }
  const size = data[at + 2], base = at + 3 + (count + 1) * size - 1
  if (size < 1 || size > 4 || at + 3 + (count + 1) * size > data.length) broken('Ein CFF-INDEX ist beschädigt.')
  const offset = (i: number) => { let v = 0; for (let k = 0; k < size; k++) v = v * 256 + data[at + 3 + i * size + k]; return v }
  const items: Uint8Array[] = []
  for (let i = 0; i < count; i++) {
    const start = base + offset(i), end = base + offset(i + 1)
    if (end < start || end > data.length) broken('Ein CFF-INDEX ist beschädigt.')
    items.push(data.subarray(start, end))
  }
  return { items, end: base + offset(count) }
}
function writeIndex(items: readonly Uint8Array[]): Uint8Array {
  if (!items.length) return Uint8Array.of(0, 0)
  const total = items.reduce((n, i) => n + i.length, 0) + 1, size = total < 0x100 ? 1 : total < 0x10000 ? 2 : total < 0x1000000 ? 3 : 4
  const out = new Uint8Array(3 + (items.length + 1) * size + total - 1)
  out[0] = items.length >> 8; out[1] = items.length & 255; out[2] = size
  let offset = 1, at = 3 + (items.length + 1) * size
  items.forEach((item, i) => {
    for (let k = 0; k < size; k++) out[3 + i * size + k] = (offset >>> (8 * (size - 1 - k))) & 255
    out.set(item, at); at += item.length; offset += item.length
  })
  for (let k = 0; k < size; k++) out[3 + items.length * size + k] = (offset >>> (8 * (size - 1 - k))) & 255
  return out
}
function readDict(data: Uint8Array): CffEntry[] {
  const entries: CffEntry[] = []
  let operands: number[] = [], start = 0
  for (let i = 0; i < data.length;) {
    const b = data[i]
    if (b <= 21) {
      const op = b === 12 ? 1200 + data[i + 1] : b
      entries.push({ op, operands, raw: data.subarray(start, i) })
      i += b === 12 ? 2 : 1; operands = []; start = i
    } else if (b === 28) { operands.push(((data[i + 1] << 24) >> 16) | data[i + 2]); i += 3 }
    else if (b === 29) { operands.push((data[i + 1] << 24) | (data[i + 2] << 16) | (data[i + 3] << 8) | data[i + 4]); i += 5 }
    else if (b === 30) {
      let text = '', done = false
      for (i++; i < data.length && !done; i++) for (const nibble of [data[i] >> 4, data[i] & 15]) {
        if (nibble === 15) { done = true; break }
        text += nibble <= 9 ? String(nibble) : ['.', 'E', 'E-', '', '-'][nibble - 10]
      }
      operands.push(Number(text))
    } else if (b >= 32 && b <= 246) { operands.push(b - 139); i++ }
    else if (b >= 247 && b <= 250) { operands.push((b - 247) * 256 + data[i + 1] + 108); i += 2 }
    else if (b >= 251 && b <= 254) { operands.push(-(b - 251) * 256 - data[i + 1] - 108); i += 2 }
    else broken('Ein CFF-DICT ist beschädigt.')
  }
  if (operands.length) broken('Ein CFF-DICT ist beschädigt.')
  return entries
}
const int32 = (v: number) => [29, (v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
/** Offsets are written as 32-bit numbers so a DICT keeps its size whatever they are; other operands stay byte for byte. */
function writeDict(entries: readonly CffEntry[], offsets: ReadonlyMap<number, number[]>): Uint8Array {
  const out: number[] = []
  for (const e of entries) {
    const values = offsets.get(e.op)
    if (values) out.push(...values.flatMap(int32)); else out.push(...e.raw)
    out.push(...(e.op >= 1200 ? [12, e.op - 1200] : [e.op]))
  }
  return Uint8Array.from(out)
}
const entry = (dict: readonly CffEntry[], op: number) => dict.find(e => e.op === op)?.operands

function readPrivate(data: Uint8Array, operands: number[] | undefined): CffPrivate {
  if (!operands || operands.length !== 2) return broken('Ein CFF-Font hat kein Private-DICT.')
  const [size, offset] = operands
  if (offset < 0 || size < 0 || offset + size > data.length) broken('Das Private-DICT eines CFF-Fonts ist beschädigt.')
  const dict = readDict(data.subarray(offset, offset + size)), subrs = entry(dict, OP.subrs)
  return { dict, subrs: subrs ? readIndex(data, offset + subrs[0]).items : [] }
}

export function readCff(data: Uint8Array): Cff {
  try {
    if (data.length < 4 || data[0] !== 1) unsupported('Nur CFF-Version 1 wird unterstützt.')
    const header = data.subarray(0, data[2])
    const names = readIndex(data, data[2]), tops = readIndex(data, names.end), strings = readIndex(data, tops.end), gsubrs = readIndex(data, strings.end)
    if (tops.items.length !== 1) unsupported('CFF-Programme mit mehreren Schriften werden nicht unterstützt.')
    const top = readDict(tops.items[0])
    if ((entry(top, OP.charstringType)?.[0] ?? 2) !== 2 || entry(top, OP.syntheticBase)) unsupported('Diese CFF-Variante wird nicht unterstützt.')
    const cs = entry(top, OP.charStrings)
    if (!cs) broken('CFF-Font ohne CharStrings.')
    const charstrings = readIndex(data, cs![0]).items, count = charstrings.length, cid = !!entry(top, OP.ros)
    const charset = [0], charsetAt = entry(top, OP.charset)?.[0] ?? 0
    if (charsetAt === 0) for (let g = 1; g < count; g++) charset.push(g)
    else if (charsetAt <= 2) unsupported('Ein vordefinierter Experten-Zeichensatz wird nicht unterstützt.')
    else {
      const format = data[charsetAt]
      let at = charsetAt + 1
      while (charset.length < count) {
        if (at >= data.length) broken('Der Zeichensatz eines CFF-Fonts ist beschädigt.')
        const first = (data[at] << 8) | data[at + 1]
        if (format === 0) { charset.push(first); at += 2 }
        else if (format === 1 || format === 2) {
          const left = format === 1 ? data[at + 2] : (data[at + 2] << 8) | data[at + 3]
          for (let k = 0; k <= left && charset.length < count; k++) charset.push(first + k)
          at += format === 1 ? 3 : 4
        } else broken('Der Zeichensatz eines CFF-Fonts ist beschädigt.')
      }
    }
    let encoding: Cff['encoding']
    if (!cid) {
      const at = entry(top, OP.encoding)?.[0] ?? 0
      if (at <= 1) encoding = at
      else {
        const format = data[at] & 0x7f, codes = new Array<number>(count).fill(0), supplements: [number, number][] = []
        let p = at + 1
        if (format === 0) { const n = data[p++]; for (let g = 1; g <= n && g < count; g++) codes[g] = data[p++] }
        else if (format === 1) { const ranges = data[p++]; let g = 1; for (let r = 0; r < ranges; r++) { const first = data[p], left = data[p + 1]; p += 2; for (let k = 0; k <= left && g < count; k++) codes[g++] = first + k } }
        else broken('Die Kodierung eines CFF-Fonts ist beschädigt.')
        if (data[at] & 0x80) { const n = data[p++]; for (let s = 0; s < n; s++, p += 3) supplements.push([data[p], (data[p + 1] << 8) | data[p + 2]]) }
        encoding = { codes, supplements }
      }
    }
    let privates: CffPrivate[], fds: CffEntry[][] | undefined, fdSelect: number[] | undefined
    if (cid) {
      const fdArray = entry(top, OP.fdArray)?.[0], select = entry(top, OP.fdSelect)?.[0]
      if (fdArray === undefined || select === undefined) return broken('CID-CFF ohne FDArray oder FDSelect.')
      fds = readIndex(data, fdArray).items.map(readDict)
      privates = fds.map(fd => readPrivate(data, entry(fd, OP.private)))
      const format = data[select]
      fdSelect = []
      if (format === 0) for (let g = 0; g < count; g++) fdSelect.push(data[select + 1 + g])
      else if (format === 3) {
        const ranges = (data[select + 1] << 8) | data[select + 2]
        for (let r = 0; r < ranges; r++) {
          const at = select + 3 + 3 * r, first = (data[at] << 8) | data[at + 1], next = (data[at + 3] << 8) | data[at + 4]
          for (let g = first; g < next && g < count; g++) fdSelect[g] = data[at + 2]
        }
      } else broken('FDSelect eines CID-CFF ist beschädigt.')
      if (fdSelect.length !== count || fdSelect.some(fd => fd === undefined || fd >= fds!.length)) broken('FDSelect eines CID-CFF ist beschädigt.')
    } else privates = [readPrivate(data, entry(top, OP.private))]
    return { header, names: names.items, top, strings: strings.items, gsubrs: gsubrs.items, charstrings, charset, encoding, privates, fds, fdSelect, cid }
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) broken('Ein CFF-Programm ist beschädigt.')
    throw error
  }
}

export function writeCff(cff: Cff): Uint8Array {
  const count = cff.charstrings.length
  const charset = Uint8Array.from([0, ...cff.charset.slice(1, count).flatMap(sid => [sid >> 8, sid & 255])])
  const enc = typeof cff.encoding === 'object' ? cff.encoding : undefined
  const encodedGlyphs = enc ? Math.min(255, Math.max(0, ...enc.codes.map((code, g) => code && g ? g : 0))) : 0
  const encoding = enc ? Uint8Array.from([enc.supplements.length ? 0x80 : 0, encodedGlyphs, ...enc.codes.slice(1, encodedGlyphs + 1), ...(enc.supplements.length ? [enc.supplements.length, ...enc.supplements.flatMap(([code, sid]) => [code, sid >> 8, sid & 255])] : [])]) : new Uint8Array(0)
  const fdSelect = cff.fdSelect ? Uint8Array.from([0, ...cff.fdSelect]) : new Uint8Array(0)
  const charstrings = writeIndex(cff.charstrings), gsubrs = writeIndex(cff.gsubrs)
  const privates = cff.privates.map(p => {
    const subrs = p.subrs.length ? writeIndex(p.subrs) : undefined
    const dict = p.dict.filter(e => e.op !== OP.subrs)
    const size = writeDict(dict, new Map()).length + (subrs ? 6 : 0)
    return { bytes: writeDict(subrs ? [...dict, { op: OP.subrs, operands: [size], raw: new Uint8Array(0) }] : dict, new Map(subrs ? [[OP.subrs, [size]]] : [])), subrs }
  })
  const topOffsets = (values: Partial<Record<number, number[]>>) => new Map(Object.entries(values).map(([k, v]) => [Number(k), v!]))
  const topFor = (o: { charset: number; encoding: number; charStrings: number; private?: [number, number]; fdArray?: number; fdSelect?: number }) =>
    writeDict(cff.top, topOffsets({ [OP.charset]: [o.charset], [OP.charStrings]: [o.charStrings], ...(enc ? { [OP.encoding]: [o.encoding] } : {}), ...(o.private ? { [OP.private]: o.private } : {}), ...(cff.cid ? { [OP.fdArray]: [o.fdArray ?? 0], [OP.fdSelect]: [o.fdSelect ?? 0] } : {}) }))
  const ensure = (op: number) => { if (!cff.top.some(e => e.op === op)) cff.top.push({ op, operands: [0], raw: new Uint8Array(0) }) }
  ensure(OP.charset); if (enc) ensure(OP.encoding)
  const fdFor = (fd: CffEntry[], priv: [number, number]) => writeDict(fd, new Map([[OP.private, priv]]))
  const topSize = topFor({ charset: 0, encoding: 0, charStrings: 0, private: [0, 0], fdArray: 0, fdSelect: 0 }).length
  const names = writeIndex(cff.names), strings = writeIndex(cff.strings)
  let at = cff.header.length + names.length + writeIndex([new Uint8Array(topSize)]).length + strings.length + gsubrs.length
  const charsetAt = at; at += charset.length
  const encodingAt = at; at += encoding.length
  const fdSelectAt = at; at += fdSelect.length
  const charstringsAt = at; at += charstrings.length
  const fdArrayAt = at
  const fdArrayBytes = cff.fds ? writeIndex(cff.fds.map(fd => fdFor(fd, [0, 0]))).length : 0
  at += fdArrayBytes
  const privateAt = privates.map(p => { const here = at; at += p.bytes.length + (p.subrs?.length ?? 0); return here })
  const top = topFor({ charset: charsetAt, encoding: encodingAt, charStrings: charstringsAt, private: cff.cid ? undefined : [privates[0].bytes.length, privateAt[0]], fdArray: fdArrayAt, fdSelect: fdSelectAt })
  const fdArray = cff.fds ? writeIndex(cff.fds.map((fd, i) => fdFor(fd, [privates[i].bytes.length, privateAt[i]]))) : new Uint8Array(0)
  const parts = [cff.header, names, writeIndex([top]), strings, gsubrs, charset, encoding, fdSelect, charstrings, fdArray, ...privates.flatMap(p => p.subrs ? [p.bytes, p.subrs] : [p.bytes])]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let w = 0
  for (const p of parts) { out.set(p, w); w += p.length }
  return out
}

const bias = (count: number) => count < 1240 ? 107 : count < 33900 ? 1131 : 32768
/** What a Type 2 charstring calls: subroutines (with their own calls) and the glyphs of a seac-like endchar. */
export function charstringCalls(cff: Cff, gid: number): { subrs: Set<number>; gsubrs: Set<number>; seac?: [number, number] } {
  const local = cff.privates[cff.fdSelect ? cff.fdSelect[gid] : 0]?.subrs ?? []
  const out: { subrs: Set<number>; gsubrs: Set<number>; seac?: [number, number] } = { subrs: new Set(), gsubrs: new Set() }
  const stack: number[] = []
  let stems = 0, ended = false
  const run = (cs: Uint8Array, depth: number) => {
    if (depth > 10) broken('Ein CFF-Charstring ist zu tief verschachtelt.')
    for (let i = 0; i < cs.length && !ended;) {
      const b = cs[i]
      if (b >= 32 || b === 28) {
        if (b === 28) { stack.push(((cs[i + 1] << 24) >> 16) | cs[i + 2]); i += 3 }
        else if (b <= 246) { stack.push(b - 139); i++ }
        else if (b <= 250) { stack.push((b - 247) * 256 + cs[i + 1] + 108); i += 2 }
        else if (b <= 254) { stack.push(-(b - 251) * 256 - cs[i + 1] - 108); i += 2 }
        else { stack.push(((cs[i + 1] << 24) | (cs[i + 2] << 16) | (cs[i + 3] << 8) | cs[i + 4]) / 65536); i += 5 }
        if (stack.length > 48) broken('Ein CFF-Charstring ist beschädigt.')
        continue
      }
      i++
      if (b === 1 || b === 3 || b === 18 || b === 23) { stems += stack.length >> 1; stack.length = 0 }
      else if (b === 19 || b === 20) { stems += stack.length >> 1; stack.length = 0; i += (stems + 7) >> 3 }
      else if (b === 10 || b === 29) {
        const list = b === 10 ? local : cff.gsubrs, index = (stack.pop() ?? NaN) + bias(list.length)
        if (!Number.isInteger(index) || index < 0 || index >= list.length) broken('Ein CFF-Charstring ruft eine fehlende Subroutine.')
        ;(b === 10 ? out.subrs : out.gsubrs).add(index)
        run(list[index], depth + 1)
      } else if (b === 11) return
      else if (b === 14) {
        if (stack.length >= 4) { const [achar, bchar] = [stack[stack.length - 1], stack[stack.length - 2]]; out.seac = [bchar, achar] }
        ended = true
      } else if (b === 12) {
        const x = cs[i++]
        if (x >= 34 && x <= 37) stack.length = 0
        else if (x === 0) stack.length = 0
        else unsupported(`Ein CFF-Charstring nutzt den Operator 12 ${x}.`)
      } else if ([4, 5, 6, 7, 8, 21, 22, 24, 25, 26, 27, 30, 31].includes(b)) { stack.length = 0 }
      else broken(`Ein CFF-Charstring enthält den unbekannten Operator ${b}.`)
    }
  }
  run(cff.charstrings[gid], 0)
  return out
}
/** Glyph name of a glyph id (non-CID fonts). */
export function cffName(cff: Cff, gid: number): string | undefined {
  const sid = cff.charset[gid]
  if (sid === undefined) return undefined
  if (sid < CFF_STANDARD_STRINGS.length) return CFF_STANDARD_STRINGS[sid]
  const s = cff.strings[sid - CFF_STANDARD_STRINGS.length]
  return s ? String.fromCharCode(...s) : undefined
}
/** Glyph id of a glyph name (non-CID) or a CID (CID fonts). */
export function cffGlyphOf(cff: Cff, key: string | number): number | undefined {
  if (typeof key === 'number') { const g = cff.charset.indexOf(key); return g >= 0 ? g : undefined }
  for (let g = 0; g < cff.charset.length; g++) if (cffName(cff, g) === key) return g
  return undefined
}
/** The glyph a code reaches through the font's own encoding (standard, or its table and supplements). */
export function cffBuiltinGlyph(cff: Cff, code: number): number | undefined {
  if (cff.cid) return undefined
  if (cff.encoding === 0 || cff.encoding === undefined) { const n = STANDARD_ENCODING[code]; return n && n !== '.notdef' ? cffGlyphOf(cff, n) : undefined }
  if (typeof cff.encoding === 'number') return undefined
  const g = cff.encoding.codes.indexOf(code)
  if (g > 0) return g
  const sup = cff.encoding.supplements.find(([c]) => c === code)
  return sup ? cff.charset.indexOf(sup[1]) : undefined
}

/** Top and font DICT operators whose operands are SIDs (ROS: the first two; BaseFontBlend: deltas). */
const SID_OPS = new Set([0, 1, 2, 3, 4, 1200, 1221, 1222, 1238])
/** Every SID the font still uses: font information, ROS, font names, glyph names (non-CID) and encoding supplements. */
export function stringRefs(cff: Cff): Set<number> {
  const out = new Set<number>()
  for (const dict of [cff.top, ...(cff.fds ?? [])]) for (const e of dict) {
    if (SID_OPS.has(e.op)) e.operands.forEach(v => out.add(v))
    else if (e.op === OP.ros) e.operands.slice(0, 2).forEach(v => out.add(v))
    else if (e.op === 1223) e.operands.reduce((sum, v) => { out.add(sum + v); return sum + v }, 0)
  }
  if (!cff.cid) cff.charset.forEach(sid => out.add(sid))
  if (typeof cff.encoding === 'object') cff.encoding.supplements.forEach(([, sid]) => out.add(sid))
  return out
}

/**
 * Keeps the glyphs in `used` and what they draw with (seac base and accent);
 * every other charstring becomes `endchar`, its name .notdef and its code 0.
 * In a CID-keyed font an emptied glyph gets a neutral CID instead: counting on
 * from the highest kept or shown CID, in glyph order. Subroutines that no kept
 * glyph calls become `return`, strings nothing names any more become empty (SIDs
 * stay). `shown` are the codes (CIDs for CID-keyed fonts) the file shows with this
 * program (code 0 must not be one of them when the font has its own encoding,
 * since emptied glyphs are moved there).
 */
export function cleanCffProgram(bytes: Uint8Array, used: ReadonlySet<number>, shown: ReadonlySet<number> = new Set()): CleanedProgram {
  const cff = readCff(bytes), count = cff.charstrings.length
  const kept = new Set<number>(), queue = [0, ...[...used].filter(g => g >= 0 && g < count)]
  const subrs = cff.privates.map(() => new Set<number>()), gsubrs = new Set<number>()
  while (queue.length) {
    const g = queue.pop()!
    if (kept.has(g)) continue
    kept.add(g)
    const calls = charstringCalls(cff, g)
    calls.subrs.forEach(s => subrs[cff.fdSelect ? cff.fdSelect[g] : 0].add(s))
    calls.gsubrs.forEach(s => gsubrs.add(s))
    if (calls.seac) {
      if (cff.cid) unsupported('Ein CID-CFF nutzt Akzent-Zusammensetzung.')
      for (const code of calls.seac) {
        const part = cffGlyphOf(cff, STANDARD_ENCODING[code] ?? '')
        if (part === undefined) broken('Eine zusammengesetzte CFF-Glyphe zeigt auf eine fehlende Glyphe.')
        queue.push(part!)
      }
    }
  }
  const emptied: number[] = []
  const originalSids = cff.charset.slice()
  let neutral = [...kept].map(g => cff.charset[g]).concat(cff.cid ? [...shown] : []).reduce((a, b) => Math.max(a, b), 0) + 1
  for (let g = 1; g < count; g++) {
    if (kept.has(g)) continue
    emptied.push(g)
    cff.charstrings[g] = Uint8Array.of(14)
    cff.charset[g] = cff.cid ? neutral++ : 0
  }
  if (neutral > 0x10000) unsupported('Ein CID-CFF hat zu viele CIDs, um geleerte Glyphen neutral zu nummerieren.')
  cff.privates.forEach((p, i) => { p.subrs = p.subrs.map((s, k) => subrs[i].has(k) ? s : Uint8Array.of(11)) })
  cff.gsubrs = cff.gsubrs.map((s, k) => gsubrs.has(k) ? s : Uint8Array.of(11))
  if (typeof cff.encoding === 'object') {
    const enc = cff.encoding
    if (shown.has(0)) unsupported('Code 0 wird gezeigt, die CFF-Schrift hat aber eine eigene Kodierung.')
    enc.codes = enc.codes.map((code, g) => g > 0 && !kept.has(g) ? 0 : code)
    const emptiedSids = new Set(emptied.map(g => originalSids[g]))
    enc.supplements = enc.supplements.filter(([code, sid]) => !emptiedSids.has(sid) && code !== 0)
  }
  const named = stringRefs(cff)
  cff.strings = cff.strings.map((s, i) => named.has(CFF_STANDARD_STRINGS.length + i) ? s : new Uint8Array(0))
  return { bytes: writeCff(cff), kept, emptied }
}
