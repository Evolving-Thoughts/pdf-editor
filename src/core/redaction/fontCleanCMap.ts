/** CMaps for the font cleaner (T26.2b): code space and CIDs of an embedded encoding CMap; ToUnicode entries to keep or drop. */
import { FontProgramError, unsupported } from './fontCleanTypes'
import { msg } from '../../i18n'

export interface CMapRange { bytes: number; low: number; high: number }
export interface CleanerCMap { codespace: CMapRange[]; cids: { low: number; high: number; cid: number }[]; identity: boolean; unicode: Map<number, string>; codeBytes: Map<number, number> }
const LIMIT = 1 << 16

export function readCMap(text: string): CleanerCMap {
  const tokens: string[] = text.replace(/%[^\r\n]*/g, ' ').match(/<[\da-fA-F\s]*>|\[|\]|\/[^\s/<>[\]()]+|[^\s/<>[\]()]+/g) ?? []
  const out: CleanerCMap = { codespace: [], cids: [], identity: false, unicode: new Map(), codeBytes: new Map() }
  const hex = (t: string | undefined) => { if (!t || !t.startsWith('<')) return unsupported(msg('redaction.cmap.cannotRead')); const h = (t as string).slice(1, -1).replace(/\s+/g, ''); return { value: h ? parseInt(h, 16) : 0, bytes: Math.max(1, h.length >> 1), hex: h } }
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === 'usecmap') { if (/^\/Identity-H$/.test(tokens[i - 1] ?? '')) out.identity = true; else unsupported(msg('redaction.cmap.refersAnotherCmap')) }
    const block = /^begin(codespacerange|bfchar|bfrange|cidchar|cidrange)$/.exec(tokens[i])?.[1]
    if (!block) continue
    const end = tokens.indexOf(`end${block}`, i)
    if (end < 0) unsupported(msg('redaction.cmap.incomplete'))
    const body = tokens.slice(i + 1, end)
    i = end
    for (let k = 0; k < body.length;) {
      if (block === 'codespacerange') { const lo = hex(body[k]), hi = hex(body[k + 1]); out.codespace.push({ bytes: lo.bytes, low: lo.value, high: hi.value }); k += 2 }
      else if (block === 'cidchar' || block === 'cidrange') {
        const lo = hex(body[k]), hi = block === 'cidrange' ? hex(body[k + 1]) : lo, cid = Number(body[k + (block === 'cidrange' ? 2 : 1)])
        if (!Number.isInteger(cid) || hi.value < lo.value) unsupported(msg('redaction.cmap.cannotRead'))
        out.cids.push({ low: lo.value, high: hi.value, cid }); k += block === 'cidrange' ? 3 : 2
      } else if (block === 'bfchar') { const src = hex(body[k]), dst = hex(body[k + 1]); out.unicode.set(src.value, dst.hex); out.codeBytes.set(src.value, src.bytes); k += 2 }
      else {
        const lo = hex(body[k]), hi = hex(body[k + 1])
        if (hi.value < lo.value || hi.value - lo.value > LIMIT || out.unicode.size > LIMIT) unsupported(msg('redaction.cmap.tounicodeCmapTooLarge'))
        if (body[k + 2] === '[') {
          const close = body.indexOf(']', k + 3)
          if (close < 0) unsupported(msg('redaction.cmap.tounicodeCmapCannotRead'))
          body.slice(k + 3, close).forEach((t, n) => { if (lo.value + n <= hi.value) { out.unicode.set(lo.value + n, hex(t).hex); out.codeBytes.set(lo.value + n, lo.bytes) } })
          k = close + 1
        } else {
          const dst = hex(body[k + 2]), head = dst.hex.slice(0, -4), last = parseInt(dst.hex.slice(-4) || '0', 16)
          for (let c = lo.value; c <= hi.value; c++) { out.unicode.set(c, head + ((last + c - lo.value) & 0xffff).toString(16).padStart(4, '0')); out.codeBytes.set(c, lo.bytes) }
          k += 3
        }
      }
    }
  }
  return out
}
/** A ToUnicode CMap with only the given entries (code → UTF-16BE hex). */
export function writeToUnicode(entries: ReadonlyMap<number, string>, codeBytes: (code: number) => number, codespace: readonly CMapRange[]): string {
  const hex = (v: number, bytes: number) => v.toString(16).padStart(2 * bytes, '0').toUpperCase()
  const ranges = codespace.length ? codespace : [{ bytes: 1, low: 0, high: 255 }]
  const list = [...entries].sort((a, b) => a[0] - b[0]), chunks: string[] = []
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100)
    chunks.push(`${part.length} beginbfchar\n${part.map(([code, dst]) => `<${hex(code, codeBytes(code))}> <${dst.toUpperCase()}>`).join('\n')}\nendbfchar`)
  }
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n${ranges.length} begincodespacerange\n${ranges.map(r => `<${hex(r.low, r.bytes)}> <${hex(r.high, r.bytes)}>`).join('\n')}\nendcodespacerange\n${chunks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`
}
export function splitCodes(bytes: Uint8Array, ranges: readonly CMapRange[]): number[] {
  const out: number[] = []
  for (let i = 0; i < bytes.length;) {
    let matched = 0, value = 0
    for (let n = 1; n <= 4 && i + n <= bytes.length && !matched; n++) { value = value * 256 + bytes[i + n - 1]; if (ranges.some(r => r.bytes === n && value >= r.low && value <= r.high)) matched = n }
    if (!matched) throw new FontProgramError('usage', msg('redaction.font.textCodeFitsNoCodeRange'))
    out.push(value); i += matched
  }
  return out
}
