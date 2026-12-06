// T26.1: minimal font programs built in code, for formats pdf-lib does not
// embed (CFF/Type1C, CIDFontType0C, Type1 eexec). Every glyph is a simple
// rectangle outline; "seven" reaches its outline through a local subroutine
// that only it uses and a global subroutine it shares with "one", so a
// cleaner (T26.2b) can show that orphaned subroutines are emptied as well.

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
/** Local subr 0: only "seven" uses it. Global subr 0: "seven" and "one" (closing left edge). */
const localSubr = () => Uint8Array.from([...t2num(SEVEN.box[2] - SEVEN.box[0]), ...t2num(0), ...t2num(0), ...t2num(SEVEN.box[3] - SEVEN.box[1]), 5, 11])
const globalSubr = () => Uint8Array.from([...t2num(-400), ...t2num(0), 5, 11])

/**
 * A CFF font program. `cid` makes it CID-keyed (ROS, FDArray, FDSelect;
 * CID = glyph index), as FontFile3/CIDFontType0C expects.
 */
export function minimalCff({ cid = false, name = 'MinimalCFF' } = {}) {
  const glyphs = MINIMAL_GLYPHS
  const strings = cid ? [ascii('Adobe'), ascii('Identity'), ascii(name)] : []
  const charstrings = cffIndex(glyphs.map(charstring))
  const charset = Uint8Array.from([0, ...glyphs.slice(1).flatMap((g, i) => cid ? [0, i + 1] : [g.sid >> 8, g.sid & 255])])
  const subrs = cffIndex([localSubr()])
  const header = Uint8Array.of(1, 0, 4, 4)
  const nameIndex = cffIndex([ascii(name)])
  const stringIndex = cffIndex(strings)
  const gsubrs = cffIndex([globalSubr()])
  // Private DICT: nominalWidthX 0 and Subrs (offset relative to the Private DICT); fixed size.
  const privSize = 2 * 5 + 2
  // Layout with fixed-size top dict; compute offsets in one pass.
  const topLen = cid ? (5 * 3 + 2) + (5 + 2) + (5 + 2) + (5 + 2) + (5 + 1) + (5 + 1) : (5 + 1) + (5 + 1) + (5 * 2 + 1)
  const topIndexLen = cffIndex([new Uint8Array(topLen)]).length
  let at = header.length + nameIndex.length + topIndexLen + stringIndex.length + gsubrs.length
  const charsetAt = at; at += charset.length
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
    : Uint8Array.from([...dictInt(charsetAt), 15, ...dictInt(charstringsAt), 17, ...dictInt(privSize), ...dictInt(privateAt), 18])
  if (top.length !== topLen) throw new Error(`CFF top dict size ${top.length} != ${topLen}`)
  const priv = Uint8Array.from([...dictInt(0), 21, ...dictInt(subrsAt - privateAt), 19])
  return concat([header, nameIndex, cffIndex([top]), stringIndex, gsubrs, charset, fdSelect, charstrings, priv, subrs, ...(cid ? [fdArray] : [])])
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
  if (glyph.box) {
    const [x0, y0, x1, y1] = glyph.box, w = x1 - x0, h = y1 - y0
    ops.push(...t1num(x0), ...t1num(y0), 21)
    if (glyph.name === 'seven') ops.push(...t1num(0), 10) // callsubr 0 draws the rectangle
    else ops.push(...t1num(w), ...t1num(0), 5, ...t1num(0), ...t1num(h), 5, ...t1num(-w), ...t1num(0), 5, 9)
  }
  ops.push(14)
  return encrypt(Uint8Array.from(ops), 4330, 4)
}
/** A Type 1 font program as FontFile expects it, with Length1/2/3. */
export function minimalType1({ name = 'MinimalType1' } = {}) {
  const clear = ascii(`%!PS-AdobeFont-1.0: ${name} 001.000\n11 dict begin\n/FontInfo 1 dict dup begin /version (001.000) readonly def end readonly def\n/FontName /${name} def\n/Encoding StandardEncoding def\n/PaintType 0 def\n/FontType 1 def\n/FontMatrix [0.001 0 0 0.001 0 0] readonly def\n/FontBBox {0 0 600 700} readonly def\ncurrentdict end\ncurrentfile eexec\n`)
  const [x0, y0, x1, y1] = SEVEN.box, w = x1 - x0, h = y1 - y0
  const subr = encrypt(Uint8Array.from([...t1num(w), ...t1num(0), 5, ...t1num(0), ...t1num(h), 5, ...t1num(-w), ...t1num(0), 5, 9, 11]), 4330, 4)
  const parts = [ascii(`dup /Private 8 dict dup begin\n/RD{string currentfile exch readstring pop}executeonly def\n/ND{noaccess def}executeonly def\n/NP{noaccess put}executeonly def\n/MinFeature{16 16}def\n/password 5839 def\n/lenIV 4 def\n/Subrs 1 array\ndup 0 ${subr.length} RD `), subr, ascii(' NP\nND\n2 index /CharStrings ' + MINIMAL_GLYPHS.length + ' dict dup begin\n')]
  for (const glyph of MINIMAL_GLYPHS) { const cs = type1Charstring(glyph); parts.push(ascii(`/${glyph.name} ${cs.length} RD `), cs, ascii(' ND\n')) }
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
