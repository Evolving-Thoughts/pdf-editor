/**
 * Type 1 programs (FontFile, eexec) for the font cleaner (T26.2b): decrypt the
 * private part, remove the CharStrings of every glyph no shown glyph reaches,
 * replace subroutines only removed glyphs called by `return`, drop removed glyphs
 * from the font's own encoding, encrypt again and report Length1/2/3.
 */
import { STANDARD_ENCODING } from '../sourceText/fontTables'
import { broken, unsupported, type CleanedProgram } from './fontCleanTypes'
import { msg } from '../../i18n'

export interface Type1Lengths { length1: number; length2: number; length3: number }
interface Entries { start: number; end: number; rd: string; close: string }
export interface Type1 {
  /** Clear text part (latin1), up to and including `eexec` and its line end. */
  clear: string
  /** Glyph name → charstring, decrypted and without the lenIV bytes. */
  charStrings: Map<string, Uint8Array>
  subrs: Uint8Array[]
  trailer: Uint8Array
  lenIV: number
  /** Decrypted private part and where its Subrs and CharStrings entries sit. */
  template: { text: string; prefix: Uint8Array; subrs?: Entries; charStrings: Entries }
}

const latin1 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return s }
const bytesOf = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0) & 255)
function decrypt(data: Uint8Array, key: number, skip: number) {
  const out = new Uint8Array(Math.max(0, data.length - skip))
  let r = key
  for (let i = 0; i < data.length; i++) { const c = data[i]; if (i >= skip) out[i - skip] = c ^ (r >> 8); r = ((c + r) * 52845 + 22719) & 0xffff }
  return out
}
function encrypt(plain: Uint8Array, key: number, prefix: Uint8Array) {
  const data = new Uint8Array(prefix.length + plain.length), out = new Uint8Array(data.length)
  data.set(prefix); data.set(plain, prefix.length)
  let r = key
  for (let i = 0; i < data.length; i++) { const c = data[i] ^ (r >> 8); out[i] = c; r = ((c + r) * 52845 + 22719) & 0xffff }
  return out
}
const isHex = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)

/** Reads entries `dup i n RD <n bytes> NP` (Subrs) or `/name n RD <n bytes> ND` (CharStrings) from `at`. */
function readEntries(text: string, at: number, subrs: boolean) {
  const found: { key: string; data: Uint8Array }[] = []
  const head = subrs ? /^\s*dup\s+(\d+)\s+(\d+)\s+(\S+)\s/ : /^\s*\/([^\s/[\]{}()<>]+)\s+(\d+)\s+(\S+)\s/
  const close = /^\s*(noaccess put|noaccess def|readonly put|readonly def|NP|ND|\|-|\||put|def)/
  let rd = '', closing = '', p = at
  const start = at
  for (;;) {
    const m = head.exec(text.slice(p, p + 300))
    if (!m) break
    const length = Number(m[2]), dataAt = p + m[0].length
    if (dataAt + length > text.length) broken(msg('redaction.type1.programDamaged'))
    const c = close.exec(text.slice(dataAt + length, dataAt + length + 40))
    if (!c) broken(msg('redaction.type1.programDamaged'))
    rd = m[3]; closing = c![1]
    found.push({ key: m[1], data: bytesOf(text.slice(dataAt, dataAt + length)) })
    p = dataAt + length + c![0].length
  }
  return { found, entries: { start, end: p, rd, close: closing } }
}

export function readType1(bytes: Uint8Array, lengths?: Partial<Type1Lengths>): Type1 {
  let clearEnd = lengths?.length1 ?? 0
  const text0 = latin1(bytes.subarray(0, Math.min(bytes.length, 1 << 20)))
  if (!/^%!(PS-AdobeFont|FontType1)/.test(text0)) broken(msg('redaction.type1.programDamagedShort'))
  const eexec = /currentfile\s+eexec\s/.exec(text0)
  if (!eexec) return broken(msg('redaction.type1.programWithoutEexecPart'))
  // Length1 is trusted only when it ends right after "eexec" and its line end.
  if (!(clearEnd > eexec.index && clearEnd <= eexec.index + eexec[0].length + 2 && /^\s*$/.test(text0.slice(eexec.index + eexec[0].length - 1, clearEnd)))) {
    clearEnd = eexec.index + eexec[0].length
    if (text0[clearEnd - 1] === '\r' && text0[clearEnd] === '\n') clearEnd++
  }
  const clear = latin1(bytes.subarray(0, clearEnd))
  let encEnd = lengths?.length2 && clearEnd + lengths.length2 <= bytes.length ? clearEnd + lengths.length2 : bytes.length
  if (!lengths?.length2) { const trailer = /0{64}/.exec(latin1(bytes.subarray(clearEnd))); if (trailer) encEnd = clearEnd + trailer.index }
  let encrypted = bytes.subarray(clearEnd, encEnd)
  if (encrypted.length >= 4 && [...encrypted.subarray(0, 4)].every(isHex)) {
    const hex = latin1(encrypted).replace(/[^\da-fA-F]/g, '')
    encrypted = Uint8Array.from({ length: hex.length >> 1 }, (_, i) => parseInt(hex.slice(2 * i, 2 * i + 2), 16))
  }
  const plain = decrypt(encrypted, 55665, 0), prefix = plain.subarray(0, 4), text = latin1(plain.subarray(4))
  const lenIV = Number(/\/lenIV\s+(-?\d+)/.exec(text)?.[1] ?? 4)
  const subrsAt = /\/Subrs\s+\d+\s+array\s/.exec(text), charAt = /\/CharStrings\s+\d+\s+dict\s+dup\s+begin\s/.exec(text)
  if (!charAt) return broken(msg('redaction.type1.programWithoutCharstrings'))
  const plainCs = (data: Uint8Array) => lenIV < 0 ? data : decrypt(data, 4330, lenIV)
  const subrs: Uint8Array[] = []
  let subrEntries: Entries | undefined
  if (subrsAt) {
    const read = readEntries(text, subrsAt.index + subrsAt[0].length, true)
    for (const { key, data } of read.found) subrs[Number(key)] = plainCs(data)
    for (let i = 0; i < subrs.length; i++) if (!subrs[i]) subrs[i] = Uint8Array.of(11)
    subrEntries = read.entries
    if (subrEntries.end > charAt.index) broken(msg('redaction.type1.programDamaged'))
  }
  const read = readEntries(text, charAt.index + charAt[0].length, false)
  if (!/^\s*end/.test(text.slice(read.entries.end, read.entries.end + 20))) broken(msg('redaction.type1.charstringsType1ProgramCannotRead'))
  const charStrings = new Map(read.found.map(({ key, data }) => [key, plainCs(data)]))
  return { clear, charStrings, subrs, trailer: bytes.subarray(encEnd), lenIV, template: { text, prefix, subrs: subrEntries, charStrings: read.entries } }
}

export function writeType1(font: Type1): { bytes: Uint8Array } & Type1Lengths {
  const { text, prefix, subrs: subrEntries, charStrings } = font.template
  const cs = (data: Uint8Array) => latin1(font.lenIV < 0 ? data : encrypt(data, 4330, new Uint8Array(font.lenIV)))
  const entries = (list: [string, Uint8Array][], e: Entries, subrs: boolean) => list.map(([key, data]) => { const body = cs(data); return subrs ? `\ndup ${key} ${body.length} ${e.rd} ${body} ${e.close}` : `\n/${key} ${body.length} ${e.rd} ${body} ${e.close}` }).join('') + '\n'
  let out = ''
  if (subrEntries) out += text.slice(0, subrEntries.start) + entries(font.subrs.map((d, i) => [String(i), d]), subrEntries, true) + text.slice(subrEntries.end, charStrings.start)
  else out += text.slice(0, charStrings.start)
  out += entries([...font.charStrings], charStrings, false) + text.slice(charStrings.end)
  const clear = bytesOf(font.clear), encrypted = encrypt(bytesOf(out), 55665, prefix)
  const bytes = new Uint8Array(clear.length + encrypted.length + font.trailer.length)
  bytes.set(clear); bytes.set(encrypted, clear.length); bytes.set(font.trailer, clear.length + encrypted.length)
  return { bytes, length1: clear.length, length2: encrypted.length, length3: font.trailer.length }
}

/** The font's own encoding: StandardEncoding, or its `dup code /name put` entries. */
export function type1Encoding(font: Pick<Type1, 'clear'>): Map<number, string> {
  const out = new Map<number, string>()
  if (/\/Encoding\s+StandardEncoding\s+def/.test(font.clear)) { STANDARD_ENCODING.forEach((n, code) => { if (n !== '.notdef') out.set(code, n) }); return out }
  for (const m of font.clear.matchAll(/dup\s+(\d+)\s*\/([^\s/[\]{}()<>]+)\s+put/g)) out.set(Number(m[1]), m[2])
  return out
}

/** What a Type 1 charstring calls (subroutines, also through OtherSubrs 3) and the glyphs of seac. */
function type1Calls(font: Type1, name: string): { subrs: Set<number>; seac?: [string, string] } {
  const out: { subrs: Set<number>; seac?: [string, string] } = { subrs: new Set() }
  const stack: number[] = [], ps: number[] = []
  let ended = false
  const run = (cs: Uint8Array, depth: number) => {
    if (depth > 10) broken(msg('redaction.type1.charstringNestedTooDeeply'))
    for (let i = 0; i < cs.length && !ended;) {
      const b = cs[i]
      if (b >= 32) {
        if (b <= 246) { stack.push(b - 139); i++ }
        else if (b <= 250) { stack.push((b - 247) * 256 + cs[i + 1] + 108); i += 2 }
        else if (b <= 254) { stack.push(-(b - 251) * 256 - cs[i + 1] - 108); i += 2 }
        else { stack.push((cs[i + 1] << 24) | (cs[i + 2] << 16) | (cs[i + 3] << 8) | cs[i + 4]); i += 5 }
        if (stack.length > 32) broken(msg('redaction.type1.charstringDamaged'))
        continue
      }
      i++
      if (b === 10) {
        const index = stack.pop()
        if (index === undefined || !Number.isInteger(index) || index < 0 || index >= font.subrs.length) return broken(msg('redaction.type1.charstringCallsMissingSubroutine'))
        out.subrs.add(index)
        run(font.subrs[index], depth + 1)
      } else if (b === 11) return
      else if (b === 14) { ended = true }
      else if (b === 12) {
        const x = cs[i++]
        if (x === 6) {
          const [bchar, achar] = stack.slice(-2)
          out.seac = [STANDARD_ENCODING[bchar] ?? '', STANDARD_ENCODING[achar] ?? '']
          ended = true
        } else if (x === 12) { const d = stack.pop(), n = stack.pop(); if (d === undefined || n === undefined || !d) broken(msg('redaction.type1.charstringDividesByZero')); stack.push(n! / d!) }
        else if (x === 16) {
          const other = stack.pop(), n = stack.pop()
          if (other === undefined || n === undefined || n < 0 || n > stack.length) return broken(msg('redaction.type1.charstringDamaged'))
          const args = stack.splice(stack.length - n, n)
          ps.push(...args.reverse())
          if (other === 3) out.subrs.add(3)
        } else if (x === 17) stack.push(ps.pop() ?? 0)
        else if ([0, 1, 2, 7, 33].includes(x)) stack.length = 0
        else unsupported(msg('redaction.type1.charstringUsesOperator12', x))
      } else if ([1, 3, 4, 5, 6, 7, 8, 9, 13, 21, 22, 30, 31].includes(b)) stack.length = 0
      else broken(msg('redaction.type1.charstringContainsUnknownOperator', b))
    }
  }
  const cs = font.charStrings.get(name)
  if (cs) run(cs, 0)
  if (out.subrs.has(3) && font.subrs.length <= 3) out.subrs.delete(3)
  return out
}

/**
 * Keeps the glyphs named in `used` (and .notdef, seac base and accent), removes
 * every other CharStrings entry, empties subroutines no kept glyph calls and drops
 * removed glyphs from the font's own encoding. Glyph "ids" in the result are
 * positions in the original CharStrings order.
 */
export function cleanType1Program(bytes: Uint8Array, lengths: Partial<Type1Lengths>, used: ReadonlySet<string>): CleanedProgram & Type1Lengths & { removed: string[] } {
  const font = readType1(bytes, lengths), order = [...font.charStrings.keys()]
  const kept = new Set<string>(), subrs = new Set<number>(), queue = ['.notdef', ...used]
  while (queue.length) {
    const name = queue.pop()!
    if (kept.has(name) || !font.charStrings.has(name)) continue
    kept.add(name)
    const calls = type1Calls(font, name)
    calls.subrs.forEach(s => subrs.add(s))
    if (calls.seac) for (const part of calls.seac) { if (!font.charStrings.has(part)) broken(msg('redaction.type1.compositeType1GlyphPointsMissingGlyph')); queue.push(part) }
  }
  const removed = order.filter(n => !kept.has(n))
  for (const name of removed) font.charStrings.delete(name)
  font.subrs = font.subrs.map((s, i) => subrs.has(i) ? s : Uint8Array.of(11))
  const gone = new Set(removed)
  font.clear = font.clear.replace(/dup\s+(\d+)\s*\/([^\s/[\]{}()<>]+)\s+put\s*/g, (all, _code, name) => gone.has(name) ? '' : all)
  const out = writeType1(font)
  return { ...out, kept: new Set(order.flatMap((n, i) => kept.has(n) ? [i] : [])), emptied: order.flatMap((n, i) => kept.has(n) ? [] : [i]), removed }
}
