// T26.1: minimal font programs built in code, for formats pdf-lib does not
// embed (CFF/Type1C, CIDFontType0C, Type1 eexec). Every glyph is a simple
// rectangle outline; "seven" reaches its outline through a local subroutine
// that only it uses and a global subroutine it shares with "one", so a
// cleaner (T26.2b) can show that orphaned subroutines are emptied as well.
// T26.2b adds a simple TrueType program (cmap, post names, composite glyphs),
// an OpenType wrapper around the CFF, and variants with an accented glyph
// (seac) and a font-internal encoding.

/** Glyphs of the minimal fonts: name, standard CFF SID, advance width, rectangle. */
export const MINIMAL_GLYPHS = [
  { name: '.notdef', sid: 0, width: 500, box: [50, 0, 450, 700] },
  { name: 'space', sid: 1, width: 250, box: null },
  { name: 'one', sid: 18, width: 500, box: [200, 0, 300, 700] },
  { name: 'seven', sid: 24, width: 500, box: [60, 0, 460, 700] },
  { name: 'A', sid: 34, width: 600, box: [40, 0, 560, 700] },
  { name: 'B', sid: 35, width: 600, box: [80, 0, 520, 700] },
  { name: 'C', sid: 36, width: 600, box: [60, 0, 540, 700] },
]
/** WinAnsi codes of the glyphs above (code → glyph index). */
export const MINIMAL_CODES = { 32: 1, 49: 2, 55: 3, 65: 4, 66: 5, 67: 6 }

const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length } return out }
const ascii = text => Uint8Array.from(text, c => c.charCodeAt(0))

// ---------- CFF (Type 2 charstrings) ----------
const t2num = v => (v >= -107 && v <= 107) ? [v + 139] : [28, (v >> 8) & 255, v & 255]
const dictInt = v => [29, (v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
function cffIndex(items) {
  if (!items.length) return Uint8Array.of(0, 0)
  const total = items.reduce((n, i) => n + i.length, 0) + 1
  const offSize = total < 256 ? 1 : total < 65536 ? 2 : 3
  const offsets = []
  let at = 1
  for (const item of [...items, null]) {
    for (let k = offSize - 1; k >= 0; k--) offsets.push((at >> (8 * k)) & 255)
    if (item) at += item.length
  }
  return concat([Uint8Array.of(items.length >> 8, items.length & 255, offSize), Uint8Array.from(offsets), ...items])
}
const BIAS = 107
/** rmoveto to the lower left corner, then the rectangle; "seven" via subroutines. */
function charstring(glyph) {
  const ops = [...t2num(glyph.width)]
  if (glyph.seac) return Uint8Array.from([...ops, ...t2num(0), ...t2num(0), ...t2num(glyph.seac[0]), ...t2num(glyph.seac[1]), 14])
  if (!glyph.box) return Uint8Array.from([...ops, 14])
  const [x0, y0, x1, y1] = glyph.box, w = x1 - x0, h = y1 - y0
  ops.push(...t2num(x0), ...t2num(y0), 21)
  if (glyph.name === 'seven') ops.push(...t2num(0 - BIAS), 10, ...t2num(0 - BIAS), 29)
  else if (glyph.name === 'one') ops.push(...t2num(w), ...t2num(0), ...t2num(0), ...t2num(h), 5, ...t2num(0 - BIAS), 29)
  else ops.push(...t2num(w), ...t2num(0), ...t2num(0), ...t2num(h), ...t2num(-w), ...t2num(0), 5)
  ops.push(14)
  return Uint8Array.from(ops)
}
const SEVEN = MINIMAL_GLYPHS.find(g => g.name === 'seven')
/** "D": built from "A" with "one" as accent (seac, StandardEncoding codes 65 and 49); only in the `seac` variants. */
const SEAC_GLYPH = { name: 'D', sid: 37, width: 600, box: null, seac: [65, 49] }
const glyphsOf = seac => seac ? [...MINIMAL_GLYPHS, SEAC_GLYPH] : MINIMAL_GLYPHS
/** Local subr 0: only "seven" uses it. Global subr 0: "seven" and "one" (closing left edge). */
const localSubr = () => Uint8Array.from([...t2num(SEVEN.box[2] - SEVEN.box[0]), ...t2num(0), ...t2num(0), ...t2num(SEVEN.box[3] - SEVEN.box[1]), 5, 11])
const globalSubr = () => Uint8Array.from([...t2num(-400), ...t2num(0), 5, 11])

/**
 * A CFF font program. `cid` makes it CID-keyed (ROS, FDArray, FDSelect;
 * CID = glyph index + `cidBase`), as FontFile3/CIDFontType0C expects. `names`
 * gives glyphs their own names (custom strings), `orphans` adds strings nothing uses.
 */
export function minimalCff({ cid = false, name = 'MinimalCFF', seac = false, encoding = false, cidBase = 0, names = {}, orphans = [] } = {}) {
  const glyphs = glyphsOf(seac)
  const custom = cid ? [] : glyphs.map(g => names[g.name]).filter(Boolean)
  const strings = [...(cid ? [ascii('Adobe'), ascii('Identity'), ascii(name)] : custom.map(ascii)), ...orphans.map(ascii)]
  const sidOf = g => names[g.name] ? 391 + custom.indexOf(names[g.name]) : g.sid
  const charstrings = cffIndex(glyphs.map(charstring))
  const charset = Uint8Array.from([0, ...glyphs.slice(1).flatMap((g, i) => { const v = cid ? cidBase + i + 1 : sidOf(g); return [v >> 8, v & 255] })])
  const subrs = cffIndex([localSubr()])
  const header = Uint8Array.of(1, 0, 4, 4)
  const nameIndex = cffIndex([ascii(name)])
  const stringIndex = cffIndex(strings)
  const gsubrs = cffIndex([globalSubr()])
  // Private DICT: nominalWidthX 0 and Subrs (offset relative to the Private DICT); fixed size.
  const privSize = 2 * 5 + 2
  // Layout with fixed-size top dict; compute offsets in one pass.
  const topLen = (cid ? (5 * 3 + 2) + (5 + 2) + (5 + 2) + (5 + 2) + (5 + 1) + (5 + 1) : (5 + 1) + (5 + 1) + (5 * 2 + 1)) + (encoding ? 5 + 1 : 0)
  const topIndexLen = cffIndex([new Uint8Array(topLen)]).length
  let at = header.length + nameIndex.length + topIndexLen + stringIndex.length + gsubrs.length
  const charsetAt = at; at += charset.length
  const CODES = { space: 32, one: 49, seven: 55, A: 65, B: 66, C: 67, D: 68 }
  const encodingTable = encoding ? Uint8Array.from([0, glyphs.length - 1, ...glyphs.slice(1).map(g => CODES[g.name])]) : new Uint8Array(0)
  const encodingAt = at; at += encodingTable.length
  const fdSelect = cid ? Uint8Array.from([0, ...glyphs.map(() => 0)]) : new Uint8Array(0)
  const fdSelectAt = at; at += fdSelect.length
  const charstringsAt = at; at += charstrings.length
  const privateAt = at; at += privSize
  const subrsAt = at; at += subrs.length
  const fdDict = cid ? Uint8Array.from([...dictInt(393), 12, 38, ...dictInt(privSize), ...dictInt(privateAt), 18]) : null
  const fdArray = cid ? cffIndex([fdDict]) : null
  const fdArrayAt = at; if (cid) at += fdArray.length
  const top = cid
    ? Uint8Array.from([...dictInt(391), ...dictInt(392), ...dictInt(0), 12, 30, ...dictInt(glyphs.length), 12, 34, ...dictInt(fdArrayAt), 12, 36, ...dictInt(fdSelectAt), 12, 37, ...dictInt(charsetAt), 15, ...dictInt(charstringsAt), 17])
    : Uint8Array.from([...dictInt(charsetAt), 15, ...dictInt(charstringsAt), 17, ...dictInt(privSize), ...dictInt(privateAt), 18, ...(encoding ? [...dictInt(encodingAt), 16] : [])])
  if (top.length !== topLen) throw new Error(`CFF top dict size ${top.length} != ${topLen}`)
  const priv = Uint8Array.from([...dictInt(0), 21, ...dictInt(subrsAt - privateAt), 19])
  return concat([header, nameIndex, cffIndex([top]), stringIndex, gsubrs, charset, encodingTable, fdSelect, charstrings, priv, subrs, ...(cid ? [fdArray] : [])])
}

// ---------- Type 1 (eexec) ----------
function encrypt(plain, key, prefix = 0) {
  const data = concat([new Uint8Array(prefix), plain]), out = new Uint8Array(data.length)
  let r = key
  for (let i = 0; i < data.length; i++) { const c = data[i] ^ (r >> 8); out[i] = c; r = ((c + r) * 52845 + 22719) & 0xffff }
  return out
}
const t1num = v => (v >= -107 && v <= 107) ? [v + 139] : (v >= 108 && v <= 1131) ? [((v - 108) >> 8) + 247, (v - 108) & 255] : (v <= -108 && v >= -1131) ? [((-v - 108) >> 8) + 251, (-v - 108) & 255] : [255, (v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
function type1Charstring(glyph) {
  const ops = [...t1num(0), ...t1num(glyph.width), 13] // hsbw
  if (glyph.seac) ops.push(...t1num(0), ...t1num(0), ...t1num(0), ...t1num(glyph.seac[0]), ...t1num(glyph.seac[1]), 12, 6)
  else if (glyph.box) {
    const [x0, y0, x1, y1] = glyph.box, w = x1 - x0, h = y1 - y0
    ops.push(...t1num(x0), ...t1num(y0), 21)
    if (glyph.name === 'seven') ops.push(...t1num(0), 10) // callsubr 0 draws the rectangle
    else ops.push(...t1num(w), ...t1num(0), 5, ...t1num(0), ...t1num(h), 5, ...t1num(-w), ...t1num(0), 5, 9)
  }
  if (!glyph.seac) ops.push(14)
  return encrypt(Uint8Array.from(ops), 4330, 4)
}
/** A Type 1 font program as FontFile expects it, with Length1/2/3. */
export function minimalType1({ name = 'MinimalType1', seac = false, customEncoding = false } = {}) {
  const glyphs = glyphsOf(seac), codes = { space: 32, one: 49, seven: 55, A: 65, B: 66, C: 67, D: 68 }
  const encoding = customEncoding ? `/Encoding 256 array\n0 1 255 {1 index exch /.notdef put} for\n${glyphs.slice(1).map(g => `dup ${codes[g.name]} /${g.name} put\n`).join('')}readonly def\n` : '/Encoding StandardEncoding def\n'
  const clear = ascii(`%!PS-AdobeFont-1.0: ${name} 001.000\n11 dict begin\n/FontInfo 1 dict dup begin /version (001.000) readonly def end readonly def\n/FontName /${name} def\n${encoding}/PaintType 0 def\n/FontType 1 def\n/FontMatrix [0.001 0 0 0.001 0 0] readonly def\n/FontBBox {0 0 600 700} readonly def\ncurrentdict end\ncurrentfile eexec\n`)
  const [x0, y0, x1, y1] = SEVEN.box, w = x1 - x0, h = y1 - y0
  const subr = encrypt(Uint8Array.from([...t1num(w), ...t1num(0), 5, ...t1num(0), ...t1num(h), 5, ...t1num(-w), ...t1num(0), 5, 9, 11]), 4330, 4)
  const parts = [ascii(`dup /Private 8 dict dup begin\n/RD{string currentfile exch readstring pop}executeonly def\n/ND{noaccess def}executeonly def\n/NP{noaccess put}executeonly def\n/MinFeature{16 16}def\n/password 5839 def\n/lenIV 4 def\n/Subrs 1 array\ndup 0 ${subr.length} RD `), subr, ascii(' NP\nND\n2 index /CharStrings ' + glyphs.length + ' dict dup begin\n')]
  for (const glyph of glyphs) { const cs = type1Charstring(glyph); parts.push(ascii(`/${glyph.name} ${cs.length} RD `), cs, ascii(' ND\n')) }
  parts.push(ascii('end\nend\nreadonly put\nnoaccess put\ndup/FontName get exch definefont pop\nmark currentfile closefile\n'))
  const encrypted = encrypt(concat(parts), 55665, 4)
  const trailer = ascii(`${'0'.repeat(64)}\n`.repeat(8) + 'cleartomark\n')
  return { bytes: concat([clear, encrypted, trailer]), length1: clear.length, length2: encrypted.length, length3: trailer.length }
}

/** An sfnt wrapper with a single CFF2 table (unsupported variable OpenType). */
export function cff2OpenType() {
  const table = Uint8Array.of(2, 0, 5, 0, 0, 0, 0, 0)
  const head = new Uint8Array(12 + 16)
  const view = new DataView(head.buffer)
  view.setUint32(0, 0x4f54544f) // 'OTTO'
  view.setUint16(4, 1)
  head.set(ascii('CFF2'), 12)
  view.setUint32(20, head.length)
  view.setUint32(24, table.length)
  return concat([head, table])
}

// ---------- sfnt (TrueType / OpenType) ----------
function sfntFile(version, tables) {
  const tags = Object.keys(tables).sort(), head = new Uint8Array(12 + 16 * tags.length), view = new DataView(head.buffer)
  view.setUint32(0, version); view.setUint16(4, tags.length)
  let at = head.length
  const bodies = []
  tags.forEach((tag, i) => {
    const data = tables[tag], padded = new Uint8Array((data.length + 3) & ~3)
    padded.set(data)
    head.set(ascii(tag), 12 + 16 * i)
    view.setUint32(12 + 16 * i + 8, at); view.setUint32(12 + 16 * i + 12, data.length)
    bodies.push(padded); at += padded.length
  })
  return concat([head, ...bodies])
}
const u16 = v => [(v >> 8) & 255, v & 255]
const u32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
/** Glyphs of the minimal TrueType: "seven" and "B" are composites of glyphs no code maps to. */
export const TRUETYPE_GLYPHS = [
  { name: '.notdef', mac: 0, width: 500, box: [50, 0, 450, 700] },
  { name: 'space', mac: 3, width: 250, box: null },
  { name: 'one', mac: 20, width: 500, box: [200, 0, 300, 700] },
  { name: 'seven', mac: 26, width: 500, parts: [7] },
  { name: 'A', mac: 36, width: 600, box: [40, 0, 560, 700] },
  { name: 'B', mac: 37, width: 600, parts: [8] },
  { name: 'C', mac: 38, width: 600, box: [60, 0, 540, 700] },
  { name: 'sevenpart', width: 500, box: [60, 0, 460, 700] },
  { name: 'bpart', width: 600, box: [80, 0, 520, 700] },
]
const TT_CODES = { 32: 1, 49: 2, 55: 3, 65: 4, 66: 5, 67: 6 }
function trueTypeGlyph(glyph) {
  if (glyph.parts) return Uint8Array.from([...u16(-1 & 0xffff), ...u16(0), ...u16(0), ...u16(600), ...u16(700), ...glyph.parts.flatMap((part, i) => [...u16(0x0003 | (i < glyph.parts.length - 1 ? 0x20 : 0)), ...u16(part), ...u16(0), ...u16(0)])])
  if (!glyph.box) return new Uint8Array(0)
  const [x0, y0, x1, y1] = glyph.box, s = v => u16(v & 0xffff)
  return Uint8Array.from([...u16(1), ...s(x0), ...s(y0), ...s(x1), ...s(y1), ...u16(3), ...u16(0), 1, 1, 1, 1, ...s(x0), ...s(x1 - x0), ...s(0), ...s(x0 - x1), ...s(y0), ...s(0), ...s(y1 - y0), ...s(0)])
}
/** cmap with a (3,1) format 4 and a (1,0) format 6 subtable over the codes of TT_CODES (Unicode = WinAnsi here). */
function minimalCmap(codes) {
  const entries = Object.entries(codes).map(([c, g]) => [Number(c), g]).sort((a, b) => a[0] - b[0])
  const segs = [...entries.map(([c, g]) => ({ start: c, end: c, delta: (g - c) & 0xffff })), { start: 0xffff, end: 0xffff, delta: 1 }], n = segs.length
  const log = Math.floor(Math.log2(n)), range = 2 * 2 ** log
  const f4 = [...u16(4), ...u16(16 + 8 * n), ...u16(0), ...u16(2 * n), ...u16(range), ...u16(log), ...u16(2 * n - range), ...segs.flatMap(s => u16(s.end)), ...u16(0), ...segs.flatMap(s => u16(s.start)), ...segs.flatMap(s => u16(s.delta)), ...segs.flatMap(() => u16(0))]
  const first = entries[0][0], last = entries[entries.length - 1][0], ids = []
  for (let c = first; c <= last; c++) ids.push(...u16(codes[c] ?? 0))
  const f6 = [...u16(6), ...u16(10 + ids.length), ...u16(0), ...u16(first), ...u16(last - first + 1), ...ids]
  return Uint8Array.from([...u16(0), ...u16(2), ...u16(1), ...u16(0), ...u32(20), ...u16(3), ...u16(1), ...u32(20 + f6.length), ...f6, ...f4])
}
function hheaFor(glyphs) { return Uint8Array.from([...u32(0x00010000), ...u16(700), ...u16(0), ...u16(0), ...u16(600), ...u16(0), ...u16(0), ...u16(600), ...u16(1), ...u16(0), ...u16(0), 0, 0, 0, 0, 0, 0, 0, 0, ...u16(0), ...u16(glyphs.length)]) }
function headFor(longLoca) { return Uint8Array.from([...u32(0x00010000), ...u32(0x00010000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(0), ...u16(1000), ...new Array(16).fill(0), ...u16(0), ...u16(0), ...u16(600), ...u16(700), ...u16(0), ...u16(8), ...u16(2), ...u16(longLoca ? 1 : 0), ...u16(0)]) }
const hmtxFor = glyphs => Uint8Array.from(glyphs.flatMap(g => [...u16(g.width), ...u16(g.box ? g.box[0] : 0)]))

/** A simple TrueType program (FontFile2 of a /TrueType font): glyf/loca (long), cmap, post format 2 names. */
export function minimalTrueType() {
  const glyphs = TRUETYPE_GLYPHS, bodies = glyphs.map(trueTypeGlyph), loca = []
  let at = 0
  for (const body of bodies) { loca.push(...u32(at)); at += body.length }
  loca.push(...u32(at))
  const custom = glyphs.filter(g => g.mac === undefined)
  const post = [...u32(0x00020000), ...new Array(28).fill(0), ...u16(glyphs.length), ...glyphs.flatMap(g => u16(g.mac ?? 258 + custom.indexOf(g))), ...custom.flatMap(g => [g.name.length, ...ascii(g.name)])]
  const maxp = [...u32(0x00010000), ...u16(glyphs.length), ...u16(4), ...u16(1), ...u16(4), ...u16(1), ...u16(2), ...new Array(12).fill(0), ...u16(1), ...u16(1)]
  return sfntFile(0x00010000, { head: headFor(true), hhea: hheaFor(glyphs), maxp: Uint8Array.from(maxp), hmtx: hmtxFor(glyphs), loca: Uint8Array.from(loca), glyf: concat(bodies), cmap: minimalCmap(TT_CODES), post: Uint8Array.from(post) })
}
/** The minimal CFF inside an OpenType wrapper (FontFile3 /OpenType), with a cmap. */
export function minimalOpenTypeCff() {
  const glyphs = MINIMAL_GLYPHS
  const post = [...u32(0x00030000), ...new Array(28).fill(0)]
  return sfntFile(0x4f54544f, { 'CFF ': minimalCff({ name: 'MinimalOTF' }), head: headFor(false), hhea: hheaFor(glyphs), maxp: Uint8Array.from([...u32(0x00005000), ...u16(glyphs.length)]), hmtx: hmtxFor(glyphs), cmap: minimalCmap(TT_CODES), post: Uint8Array.from(post) })
}
