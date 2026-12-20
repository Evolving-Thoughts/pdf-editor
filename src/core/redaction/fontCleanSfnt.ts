/**
 * TrueType / OpenType programs for the font cleaner (T26.2b): read and write the
 * table directory, empty glyphs in glyf/loca (a kept composite keeps its
 * components) or in the CFF table, drop cmap entries and post names of emptied
 * glyphs, and keep only the tables a PDF renderer reads (kerning and layout
 * tables would still name emptied glyphs).
 */
import { glyphNameUnicode } from '../sourceText/fontTables'
import { cleanCffProgram } from './fontCleanCff'
import { broken, unsupported, type CleanedProgram } from './fontCleanTypes'
import { msg } from '../../i18n'

interface Sfnt { version: number; tables: Map<string, Uint8Array> }
/** Tables PDF renderers use for embedded programs; everything else is dropped when cleaning. */
const SFNT_TABLES = new Set(['head', 'hhea', 'hmtx', 'maxp', 'loca', 'glyf', 'cmap', 'post', 'OS/2', 'name', 'cvt ', 'fpgm', 'prep', 'gasp', 'CFF '])
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

export function readSfnt(bytes: Uint8Array): Sfnt {
  if (bytes.length < 12) broken(msg('redaction.program.tooShort'))
  const v = view(bytes), version = v.getUint32(0)
  if (![0x00010000, 0x74727565, 0x4f54544f].includes(version)) broken(msg('redaction.program.notTruetypeOpentype'))
  const count = v.getUint16(4), tables = new Map<string, Uint8Array>()
  if (12 + 16 * count > bytes.length) broken(msg('redaction.program.tableDirectoryFontDamaged'))
  for (let i = 0; i < count; i++) {
    const at = 12 + 16 * i, tag = String.fromCharCode(...bytes.subarray(at, at + 4)), offset = v.getUint32(at + 8), length = v.getUint32(at + 12)
    if (offset + length > bytes.length) broken(msg('redaction.program.tableExtendsBeyondFontProgram', tag))
    tables.set(tag, bytes.subarray(offset, offset + length))
  }
  return { version, tables }
}

const checksum = (data: Uint8Array) => { let sum = 0; for (let i = 0; i < data.length; i += 4) sum = (sum + ((data[i] << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0))) >>> 0; return sum }
export function writeSfnt(version: number, tables: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort(), n = tags.length, log = Math.floor(Math.log2(Math.max(1, n))), range = 16 * 2 ** log
  const total = 12 + 16 * n + tags.reduce((sum, tag) => sum + ((tables.get(tag)!.length + 3) & ~3), 0)
  const out = new Uint8Array(total), v = view(out)
  v.setUint32(0, version); v.setUint16(4, n); v.setUint16(6, range); v.setUint16(8, log); v.setUint16(10, 16 * n - range)
  let at = 12 + 16 * n, headAt = -1
  tags.forEach((tag, i) => {
    const data = Uint8Array.from(tables.get(tag)!)
    if (tag === 'head' && data.length >= 12) { view(data).setUint32(8, 0); headAt = at }
    for (let k = 0; k < 4; k++) out[12 + 16 * i + k] = tag.charCodeAt(k)
    v.setUint32(12 + 16 * i + 4, checksum(data)); v.setUint32(12 + 16 * i + 8, at); v.setUint32(12 + 16 * i + 12, data.length)
    out.set(data, at); at += (data.length + 3) & ~3
  })
  if (headAt >= 0) v.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0)
  return out
}

// ---------- glyf / loca ----------
interface Glyf { count: number; long: boolean; offsets: number[]; parts: Map<number, number[]> }
function readGlyf(sfnt: Sfnt): Glyf {
  const head = sfnt.tables.get('head'), maxp = sfnt.tables.get('maxp'), loca = sfnt.tables.get('loca'), glyf = sfnt.tables.get('glyf')
  if (!head || !maxp || !loca || !glyf || head.length < 54 || maxp.length < 6) return broken(msg('redaction.program.truetypeFontWithoutGlyfLoca'))
  const long = view(head).getInt16(50) === 1, count = view(maxp).getUint16(4), l = view(loca), g = view(glyf)
  if (loca.length < (count + 1) * (long ? 4 : 2)) broken(msg('redaction.program.truetypeFontLocaTooShort'))
  const offsets = Array.from({ length: count + 1 }, (_, i) => long ? l.getUint32(4 * i) : 2 * l.getUint16(2 * i))
  const parts = new Map<number, number[]>()
  for (let gid = 0; gid < count; gid++) {
    const start = offsets[gid], end = offsets[gid + 1]
    if (end < start || end > glyf.length) broken(msg('redaction.program.truetypeFontLocaPointsOutsideGlyf'))
    if (end - start < 10 || g.getInt16(start) >= 0) continue
    const used: number[] = []
    let at = start + 10, flags: number
    do {
      if (at + 4 > end) broken(msg('redaction.program.truetypeFontCompositeGlyphDamaged'))
      flags = g.getUint16(at)
      const part = g.getUint16(at + 2)
      if (part >= count) broken(msg('redaction.program.truetypeFontCompositeGlyphPointsMissing'))
      used.push(part)
      at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0)
    } while (flags & 0x20)
    parts.set(gid, used)
  }
  return { count, long, offsets, parts }
}

// ---------- cmap ----------
interface CmapTable { platform: number; encoding: number; map: Map<number, number> }
function readCmapSubtable(data: Uint8Array, at: number): Map<number, number> | undefined {
  const v = view(data), format = v.getUint16(at), map = new Map<number, number>()
  if (format === 0) { for (let c = 0; c < 256; c++) { const g = data[at + 6 + c]; if (g) map.set(c, g) } }
  else if (format === 4) {
    const n = v.getUint16(at + 6) / 2, ends = at + 14, starts = ends + 2 * n + 2, deltas = starts + 2 * n, ranges = deltas + 2 * n
    for (let s = 0; s < n; s++) {
      const end = v.getUint16(ends + 2 * s), start = v.getUint16(starts + 2 * s), delta = v.getUint16(deltas + 2 * s), range = v.getUint16(ranges + 2 * s)
      if (end - start > 0xffff) broken(msg('redaction.program.cmapDamaged'))
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g: number
        if (!range) g = (c + delta) & 0xffff
        else {
          const pos = ranges + 2 * s + range + 2 * (c - start)
          if (pos + 2 > data.length) broken(msg('redaction.program.cmapDamaged'))
          g = v.getUint16(pos); if (g) g = (g + delta) & 0xffff
        }
        if (g) map.set(c, g)
      }
    }
  } else if (format === 6) {
    const first = v.getUint16(at + 6), count = v.getUint16(at + 8)
    for (let i = 0; i < count; i++) { const g = v.getUint16(at + 10 + 2 * i); if (g) map.set(first + i, g) }
  } else if (format === 12) {
    const groups = v.getUint32(at + 12)
    if (groups > 1 << 16) broken(msg('redaction.program.cmapTooLarge'))
    for (let i = 0; i < groups; i++) {
      const g0 = at + 16 + 12 * i, start = v.getUint32(g0), end = v.getUint32(g0 + 4), gid = v.getUint32(g0 + 8)
      if (end < start || end - start > 1 << 16) broken(msg('redaction.program.cmapDamaged'))
      for (let c = start; c <= end; c++) if (gid + c - start) map.set(c, gid + c - start)
    }
  } else if (format === 14) return undefined
  else unsupported(msg('redaction.program.cmapInFormatNotSupported', format))
  return map
}
export function readCmap(sfnt: Sfnt): CmapTable[] {
  const data = sfnt.tables.get('cmap')
  if (!data) return []
  const v = view(data), out: CmapTable[] = []
  try {
    for (let i = 0; i < v.getUint16(2); i++) {
      const platform = v.getUint16(4 + 8 * i), encoding = v.getUint16(6 + 8 * i), map = readCmapSubtable(data, v.getUint32(8 + 8 * i))
      if (map) out.push({ platform, encoding, map })
    }
  } catch (error) { if (error instanceof RangeError) broken(msg('redaction.program.cmapDamaged')); throw error }
  return out
}
const u16 = (v: number) => [(v >> 8) & 255, v & 255]
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
function writeCmapSubtable(map: ReadonlyMap<number, number>): number[] {
  const entries = [...map].filter(([c]) => c !== 0xffff).sort((a, b) => a[0] - b[0])
  if (entries.some(([c]) => c > 0xffff)) {
    const groups: [number, number, number][] = []
    for (const [c, g] of entries) { const last = groups[groups.length - 1]; if (last && c === last[1] + 1 && g === last[2] + c - last[0]) last[1] = c; else groups.push([c, c, g]) }
    return [...u16(12), 0, 0, ...u32(16 + 12 * groups.length), ...u32(0), ...u32(groups.length), ...groups.flatMap(([s, e, g]) => [...u32(s), ...u32(e), ...u32(g)])]
  }
  const segs: { start: number; end: number; delta: number }[] = []
  for (const [c, g] of entries) { const last = segs[segs.length - 1]; if (last && c === last.end + 1 && ((g - c) & 0xffff) === last.delta) last.end = c; else segs.push({ start: c, end: c, delta: (g - c) & 0xffff }) }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 })
  const n = segs.length, log = Math.floor(Math.log2(n)), range = 2 * 2 ** log
  return [...u16(4), ...u16(16 + 8 * n), ...u16(0), ...u16(2 * n), ...u16(range), ...u16(log), ...u16(2 * n - range), ...segs.flatMap(s => u16(s.end)), 0, 0, ...segs.flatMap(s => u16(s.start)), ...segs.flatMap(s => u16(s.delta)), ...segs.flatMap(() => u16(0))]
}
function writeCmap(tables: readonly CmapTable[]): Uint8Array {
  const bodies = tables.map(t => writeCmapSubtable(t.map)), head = 4 + 8 * tables.length
  let at = head
  const records = tables.flatMap((t, i) => { const r = [...u16(t.platform), ...u16(t.encoding), ...u32(at)]; at += bodies[i].length; return r })
  return Uint8Array.from([...u16(0), ...u16(tables.length), ...records, ...bodies.flat()])
}

// ---------- post ----------
const MAC_NAMES = '.notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde Adieresis Aring Ccedilla Eacute Ntilde Odieresis Udieresis aacute agrave acircumflex adieresis atilde aring ccedilla eacute egrave ecircumflex edieresis iacute igrave icircumflex idieresis ntilde oacute ograve ocircumflex odieresis otilde uacute ugrave ucircumflex udieresis dagger degree cent sterling section bullet paragraph germandbls registered copyright trademark acute dieresis notequal AE Oslash infinity plusminus lessequal greaterequal yen mu partialdiff summation product pi integral ordfeminine ordmasculine Omega ae oslash questiondown exclamdown logicalnot radical florin approxequal Delta guillemotleft guillemotright ellipsis nonbreakingspace Agrave Atilde Otilde OE oe endash emdash quotedblleft quotedblright quoteleft quoteright divide lozenge ydieresis Ydieresis fraction currency guilsinglleft guilsinglright fi fl daggerdbl periodcentered quotesinglbase quotedblbase perthousand Acircumflex Ecircumflex Aacute Edieresis Egrave Iacute Icircumflex Idieresis Igrave Oacute Ocircumflex apple Ograve Uacute Ucircumflex Ugrave dotlessi circumflex tilde macron breve dotaccent ring cedilla hungarumlaut ogonek caron Lslash lslash Scaron scaron Zcaron zcaron brokenbar Eth eth Yacute yacute Thorn thorn minus multiply onesuperior twosuperior threesuperior onehalf onequarter threequarters franc Gbreve gbreve Idotaccent Scedilla scedilla Cacute cacute Ccaron ccaron dcroat'.split(' ')
interface Post { version: number; indices?: number[]; custom?: string[] }
function readPost(sfnt: Sfnt): Post | undefined {
  const data = sfnt.tables.get('post')
  if (!data) return undefined
  if (data.length < 32) broken(msg('redaction.program.postTableDamaged'))
  const v = view(data), version = v.getUint32(0)
  if (version === 0x00010000 || version === 0x00030000) return { version }
  if (version !== 0x00020000) return unsupported(msg('redaction.program.thisPostTableNotSupported'))
  const count = v.getUint16(32), indices = Array.from({ length: count }, (_, i) => v.getUint16(34 + 2 * i)), custom: string[] = []
  for (let at = 34 + 2 * count; at < data.length;) { const len = data[at]; if (at + 1 + len > data.length) broken(msg('redaction.program.postTableDamaged')); custom.push(String.fromCharCode(...data.subarray(at + 1, at + 1 + len))); at += 1 + len }
  if (indices.some(i => i >= 258 + custom.length)) broken(msg('redaction.program.postTableDamaged'))
  return { version, indices, custom }
}
/** Glyph names of a post table (format 1 and 2), by glyph id. */
export function postNames(sfnt: Sfnt): (string | undefined)[] {
  const post = readPost(sfnt)
  if (!post) return []
  if (post.version === 0x00010000) return MAC_NAMES.slice()
  return post.indices?.map(i => i < 258 ? MAC_NAMES[i] : post.custom![i - 258]) ?? []
}
function writePost(data: Uint8Array, post: Post, kept: ReadonlySet<number>): Uint8Array {
  if (!post.indices) return data
  const indices = post.indices.map((index, gid) => kept.has(gid) ? index : 0), names: string[] = [], remap = new Map<number, number>()
  for (const index of indices) if (index >= 258 && !remap.has(index)) { remap.set(index, 258 + names.length); names.push(post.custom![index - 258]) }
  return Uint8Array.from([...data.subarray(0, 32), ...u16(indices.length), ...indices.flatMap(i => u16(remap.get(i) ?? i)), ...names.flatMap(n => [n.length, ...Array.from(n, c => c.charCodeAt(0))])])
}

/**
 * Glyph ids a simple TrueType/OpenType font may draw for a code, in any renderer:
 * every cmap subtable (also the 0xF000 ranges of symbolic fonts), the Unicode of the
 * glyph name, the post name, and the code itself when there is no cmap. Keeping the
 * union means no viewer loses a shown glyph.
 */
export function simpleGlyphIds(cmaps: readonly CmapTable[], names: readonly (string | undefined)[], code: number, glyph: string | undefined, count: number): number[] {
  const out = new Set<number>()
  for (const { map } of cmaps) for (const c of [code, 0xf000 + code, 0xf100 + code, 0xf200 + code]) { const g = map.get(c); if (g) out.add(g) }
  const unicode = glyph ? glyphNameUnicode(glyph) : undefined
  if (unicode) for (const { map } of cmaps) { const g = map.get(unicode.codePointAt(0)!); if (g) out.add(g) }
  if (glyph) names.forEach((n, gid) => { if (n === glyph && gid) out.add(gid) })
  if (!cmaps.length && code < count) out.add(code)
  return [...out].filter(g => g < count)
}
export function glyphCount(sfnt: Sfnt) { const maxp = sfnt.tables.get('maxp'); if (!maxp || maxp.length < 6) return broken(msg('redaction.program.fontWithoutMaxp')); return view(maxp).getUint16(4) }

/** Advance and side bearing of every emptied glyph become 0 (hmtx is rewritten, hhea follows). */
function zeroAdvances(sfnt: Sfnt, tables: Map<string, Uint8Array>, kept: ReadonlySet<number>) {
  const hhea = sfnt.tables.get('hhea'), hmtx = sfnt.tables.get('hmtx')!, count = glyphCount(sfnt)
  if (!hhea || hhea.length < 36) return broken(msg('redaction.program.fontWithoutValidHheaTable'))
  const long = view(hhea).getUint16(34), h = view(hmtx)
  if (!long || hmtx.length < 4 * long) broken(msg('redaction.program.hmtxTableFontTooShort'))
  // Subsetters (Word) often cut the trailing side bearings; viewers read the missing ones as 0, and so does the rewrite.
  const trailing = (g: number) => { const at = 4 * long + 2 * (g - long); return at + 2 <= hmtx.length ? h.getUint16(at) : 0 }
  const advance: number[] = [], bearing: number[] = []
  for (let g = 0; g < count; g++) {
    const keep = kept.has(g)
    advance.push(keep ? h.getUint16(4 * Math.min(g, long - 1)) : 0)
    bearing.push(keep ? (g < long ? h.getUint16(4 * g + 2) : trailing(g)) : 0)
  }
  let n = count
  while (n > 1 && advance[n - 1] === advance[n - 2]) n--
  tables.set('hmtx', Uint8Array.from([...advance.slice(0, n).flatMap((a, g) => [...u16(a), ...u16(bearing[g])]), ...bearing.slice(n).flatMap(u16)]))
  const head = Uint8Array.from(hhea)
  view(head).setUint16(10, advance.reduce((a, b) => Math.max(a, b), 0)); view(head).setUint16(34, n)
  tables.set('hhea', head)
}

/** Empties every glyph that `used` does not reach (glyph 0 stays), drops its cmap entries, post name and advance, and keeps only `SFNT_TABLES`. */
export function cleanSfntProgram(bytes: Uint8Array, used: ReadonlySet<number>, shown?: ReadonlySet<number>): CleanedProgram {
  const sfnt = readSfnt(bytes), tables = new Map<string, Uint8Array>()
  if (sfnt.tables.has('CFF2')) unsupported(msg('redaction.font.opentypeFontsWithCff2NotSupported'))
  for (const [tag, data] of sfnt.tables) if (SFNT_TABLES.has(tag)) tables.set(tag, data)
  let kept: Set<number>, emptied: number[]
  const cff = sfnt.tables.get('CFF ')
  if (cff) {
    const cleaned = cleanCffProgram(cff, used, shown)
    tables.set('CFF ', cleaned.bytes); kept = new Set(cleaned.kept); emptied = cleaned.emptied
  } else {
    const glyf = readGlyf(sfnt), data = sfnt.tables.get('glyf')!
    kept = new Set([0])
    const queue = [...used].filter(g => g < glyf.count)
    while (queue.length) { const g = queue.pop()!; if (kept.has(g)) continue; kept.add(g); queue.push(...(glyf.parts.get(g) ?? [])) }
    emptied = []
    const bodies: Uint8Array[] = [], offsets: number[] = []
    let at = 0
    for (let gid = 0; gid < glyf.count; gid++) {
      offsets.push(at)
      if (!kept.has(gid)) { emptied.push(gid); continue }
      const body = data.subarray(glyf.offsets[gid], glyf.offsets[gid + 1]), padded = new Uint8Array((body.length + 3) & ~3)
      padded.set(body); bodies.push(padded); at += padded.length
    }
    offsets.push(at)
    const long = glyf.long || at > 0x1fffe
    const glyfOut = new Uint8Array(at)
    let w = 0
    for (const body of bodies) { glyfOut.set(body, w); w += body.length }
    tables.set('glyf', glyfOut)
    tables.set('loca', Uint8Array.from(offsets.flatMap(o => long ? u32(o) : u16(o / 2))))
    if (long !== glyf.long) { const head = Uint8Array.from(tables.get('head')!); view(head).setInt16(50, 1); tables.set('head', head) }
  }
  const cmaps = readCmap(sfnt)
  if (sfnt.tables.has('cmap')) tables.set('cmap', writeCmap(cmaps.map(t => ({ ...t, map: new Map([...t.map].filter(([, g]) => kept.has(g))) }))))
  const post = readPost(sfnt)
  if (post) tables.set('post', writePost(sfnt.tables.get('post')!, post, kept))
  if (sfnt.tables.has('hmtx')) zeroAdvances(sfnt, tables, kept)
  return { bytes: writeSfnt(sfnt.version, tables), kept, emptied }
}
