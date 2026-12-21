/** Minimal CMap reader for the verifier: code space ranges, CID mappings and ToUnicode entries. */
import { VerifyError } from './streams'
import { msg } from '../../i18n'

interface CodeRange { bytes: number; low: number; high: number }
export interface ParsedCMap {
  codespace: CodeRange[]
  cids: { low: number; high: number; cid: number }[]
  /** Codes with a ToUnicode entry (bfchar/bfrange), with their text where it can be read. */
  unicode: Map<number, string>
  usesIdentity: boolean
}
const MAX_ENTRIES = 1 << 17
const hexValue = (hex: string) => { const clean = hex.replace(/\s+/g, ''); if (clean.length > 8 || !/^[\da-f]*$/i.test(clean)) throw new VerifyError(msg('redaction.cmap.containsInvalidCode')); return { value: clean ? parseInt(clean, 16) : 0, bytes: Math.max(1, Math.ceil(clean.length / 2)), hex: clean } }
const utf16 = (hex: string) => { let out = ''; for (let i = 0; i + 4 <= hex.length; i += 4) out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16)); return out }

export function parseCMap(text: string): ParsedCMap {
  const tokens: string[] = text.replace(/%[^\r\n]*/g, ' ').match(/<[\da-fA-F\s]*>|\[|\]|\/[^\s/<>[\]()]+|\((?:\\.|[^\\)])*\)|[^\s/<>[\]()]+/g) ?? []
  const map: ParsedCMap = { codespace: [], cids: [], unicode: new Map(), usesIdentity: false }
  let entries = 0
  const count = (n: number) => { entries += n; if (entries > MAX_ENTRIES) throw new VerifyError(msg('redaction.cmap.tooLargeForCheck')) }
  const isHex = (t: string | undefined) => !!t && t.startsWith('<')
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === 'usecmap') { if (/^\/Identity-[HV]$/.test(tokens[i - 1] ?? '')) map.usesIdentity = true; else throw new VerifyError(msg('redaction.cmap.refersAnotherCmap')) }
    const block = /^begin(codespacerange|bfchar|bfrange|cidchar|cidrange)$/.exec(t)?.[1]
    if (!block) continue
    const end = tokens.indexOf(`end${block}`, i)
    if (end < 0) throw new VerifyError(msg('redaction.cmap.incomplete'))
    const body = tokens.slice(i + 1, end)
    i = end
    let k = 0
    while (k < body.length) {
      if (block === 'codespacerange') {
        if (!isHex(body[k]) || !isHex(body[k + 1])) throw new VerifyError(msg('redaction.cmap.containsInvalidCodeRange'))
        const low = hexValue(body[k].slice(1, -1)), high = hexValue(body[k + 1].slice(1, -1))
        map.codespace.push({ bytes: low.bytes, low: low.value, high: high.value }); k += 2
      } else if (block === 'cidchar' || block === 'cidrange') {
        const low = hexValue(body[k].slice(1, -1)), high = block === 'cidrange' ? hexValue(body[k + 1].slice(1, -1)) : low, cid = Number(body[k + (block === 'cidrange' ? 2 : 1)])
        if (!isHex(body[k]) || !Number.isInteger(cid) || high.value < low.value) throw new VerifyError(msg('redaction.cmap.containsInvalidCidMapping'))
        map.cids.push({ low: low.value, high: high.value, cid }); k += block === 'cidrange' ? 3 : 2
      } else if (block === 'bfchar') {
        if (!isHex(body[k])) throw new VerifyError(msg('redaction.cmap.tounicodeCmapDamaged'))
        const src = hexValue(body[k].slice(1, -1)), dst = body[k + 1]
        count(1); map.unicode.set(src.value, isHex(dst) ? utf16(dst.slice(1, -1).replace(/\s+/g, '')) : ''); k += 2
      } else {
        if (!isHex(body[k]) || !isHex(body[k + 1])) throw new VerifyError(msg('redaction.cmap.tounicodeCmapDamaged'))
        const low = hexValue(body[k].slice(1, -1)), high = hexValue(body[k + 1].slice(1, -1))
        if (high.value < low.value) throw new VerifyError(msg('redaction.cmap.tounicodeCmapDamaged'))
        count(high.value - low.value + 1)
        if (body[k + 2] === '[') {
          const close = body.indexOf(']', k + 3)
          if (close < 0) throw new VerifyError(msg('redaction.cmap.tounicodeCmapDamaged'))
          const items = body.slice(k + 3, close)
          for (let code = low.value; code <= high.value; code++) { const item = items[code - low.value]; map.unicode.set(code, item && isHex(item) ? utf16(item.slice(1, -1).replace(/\s+/g, '')) : '') }
          k = close + 1
        } else {
          const dst = body[k + 2]
          if (!isHex(dst)) throw new VerifyError(msg('redaction.cmap.tounicodeCmapDamaged'))
          const base = dst.slice(1, -1).replace(/\s+/g, ''), head = base.slice(0, -4), last = parseInt(base.slice(-4) || '0', 16)
          for (let code = low.value; code <= high.value; code++) map.unicode.set(code, utf16(head) + String.fromCharCode((last + code - low.value) & 0xffff))
          k += 3
        }
      }
    }
  }
  return map
}
/** Splits shown bytes into codes along the code space ranges. */
export function splitCodes(bytes: Uint8Array, ranges: readonly CodeRange[]) {
  const out: { code: number; length: number }[] = []
  for (let i = 0; i < bytes.length;) {
    let matched = 0, value = 0
    for (let n = 1; n <= 4 && i + n <= bytes.length && !matched; n++) {
      value = value * 256 + bytes[i + n - 1]
      if (ranges.some(r => r.bytes === n && value >= r.low && value <= r.high)) matched = n
    }
    if (!matched) throw new VerifyError(msg('redaction.font.textCodeFitsNoCodeRange'))
    out.push({ code: value, length: matched }); i += matched
  }
  return out
}
