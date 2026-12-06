/** Bounded, synchronous stream decoding for the remover (worker-safe). Anything unusual falls back. */
import { Inflate, Unzlib } from 'fflate'
import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFObject, type PDFRawStream } from 'pdf-lib'
import { Fallback, fallback, type FallbackReason } from './removePlan'

/** What content (page, form, Type3 procedure) may weigh decoded before the page falls back. */
export const CONTENT_LIMIT = 512 * 1024

class TooLarge extends Error {}
function inflate(data: Uint8Array, limit: number): Uint8Array {
  const run = (Kind: typeof Unzlib | typeof Inflate) => {
    const chunks: Uint8Array[] = []
    let total = 0
    const stream = new Kind(chunk => { total += chunk.length; if (total > limit) throw new TooLarge(); chunks.push(chunk) })
    stream.push(data, true)
    const out = new Uint8Array(total)
    let at = 0
    for (const chunk of chunks) { out.set(chunk, at); at += chunk.length }
    return out
  }
  try { return run(Unzlib) } catch (error) { if (error instanceof TooLarge) throw error; return run(Inflate) }
}
function asciiHex(input: Uint8Array): Uint8Array {
  const out: number[] = []
  let high = -1
  for (const c of input) {
    if (c === 62) break
    if (c <= 32) continue
    const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1
    if (v < 0) throw new Error('ASCIIHex')
    if (high < 0) high = v; else { out.push(high * 16 + v); high = -1 }
  }
  if (high >= 0) out.push(high * 16)
  return Uint8Array.from(out)
}
function ascii85(input: Uint8Array): Uint8Array {
  const out: number[] = []
  let group: number[] = []
  const flush = (count: number) => { let v = 0; for (let i = 0; i < 5; i++) v = v * 85 + (group[i] ?? 84); for (let i = 0; i < count - 1; i++) out.push(Math.floor(v / 256 ** (3 - i)) % 256); group = [] }
  for (const c of input) {
    if (c === 126) break
    if (c <= 32) continue
    if (c === 122 && !group.length) { out.push(0, 0, 0, 0); continue }
    if (c < 33 || c > 117) throw new Error('ASCII85')
    group.push(c - 33)
    if (group.length === 5) flush(5)
  }
  if (group.length) flush(group.length)
  return Uint8Array.from(out)
}
const listOf = (value: PDFObject | undefined, dict: PDFDict) => value instanceof PDFArray ? value.asArray().map(v => dict.context.lookup(v)) : value === undefined ? [] : [value]

/** The filter names of a stream, outermost first. */
export function filtersOf(stream: PDFRawStream): string[] {
  return listOf(stream.dict.lookup(PDFName.of('Filter')), stream.dict).map(f => f instanceof PDFName ? f.decodeText() : '?')
}

/** Decodes Flate (without predictor), ASCIIHex and ASCII85; everything else falls back with `unsupported`. */
export function decode(stream: PDFRawStream, limit: number, tooLarge: FallbackReason, unsupported: FallbackReason): Uint8Array {
  const dict = stream.dict
  if (dict.has(PDFName.of('F'))) fallback(unsupported, 'Ein Datenstrom verweist auf eine externe Datei.')
  const params = listOf(dict.lookup(PDFName.of('DecodeParms')), dict)
  let bytes: Uint8Array = stream.contents
  try {
    filtersOf(stream).forEach((name, i) => {
      const param = params[i]
      if (param instanceof PDFDict) { const p = param.lookup(PDFName.of('Predictor')); if (p !== undefined && !(p instanceof PDFNumber && p.asNumber() === 1)) fallback(unsupported, 'Vorhersagefilter') }
      if (name === 'FlateDecode' || name === 'Fl') bytes = inflate(bytes, limit)
      else if (name === 'ASCIIHexDecode' || name === 'AHx') bytes = asciiHex(bytes)
      else if (name === 'ASCII85Decode' || name === 'A85') bytes = ascii85(bytes)
      else fallback(unsupported, `Filter ${name}`)
      if (bytes.length > limit) throw new TooLarge()
    })
  } catch (error) {
    if (error instanceof TooLarge) fallback(tooLarge, 'Ein Datenstrom ist zu groß.')
    if (error instanceof Fallback) throw error
    fallback(unsupported, 'Ein Datenstrom ist beschädigt.')
  }
  if (bytes.length > limit) fallback(tooLarge, 'Ein Datenstrom ist zu groß.')
  return bytes
}

export function latin1(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return text
}
export const bytesOf = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0) & 255)
