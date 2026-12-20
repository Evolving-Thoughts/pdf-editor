/** Bounded, synchronous stream decoding for the remover (worker-safe). Anything unusual falls back. */
import { Inflate, Unzlib } from 'fflate'
import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFObject, type PDFRawStream } from 'pdf-lib'
import { Fallback, fallback, type FallbackReason } from './removePlan'
import { msg } from '../../i18n'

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
function filtersOf(stream: PDFRawStream): string[] {
  return listOf(stream.dict.lookup(PDFName.of('Filter')), stream.dict).map(f => f instanceof PDFName ? f.decodeText() : '?')
}

/** Undoes a PNG (10–15) or TIFF (2, 8 bit) predictor; anything else falls back. */
function unpredict(data: Uint8Array, param: PDFDict, unsupported: FallbackReason): Uint8Array {
  const value = (key: string, otherwise: number) => { const v = param.lookup(PDFName.of(key)); return v instanceof PDFNumber ? v.asNumber() : otherwise }
  const predictor = value('Predictor', 1), colors = value('Colors', 1), bpc = value('BitsPerComponent', 8), columns = value('Columns', 1)
  if (predictor === 1) return data
  if (![1, 2, 4, 8, 16].includes(bpc) || !Number.isInteger(colors) || colors < 1 || colors > 32 || !Number.isInteger(columns) || columns < 1) return fallback(unsupported, msg('redaction.stream.predictorFilterWithInvalidValues'))
  const pixel = Math.max(1, Math.ceil(colors * bpc / 8)), row = Math.ceil(colors * bpc * columns / 8)
  if (predictor === 2) {
    if (bpc !== 8) return fallback(unsupported, msg('redaction.stream.tiffPredictorWithThisBitDepth'))
    const out = data.slice()
    for (let start = 0; start + row <= out.length; start += row) for (let i = colors; i < row; i++) out[start + i] = (out[start + i] + out[start + i - colors]) & 255
    return out
  }
  if (predictor < 10 || predictor > 15) return fallback(unsupported, msg('redaction.stream.predictorFilter'))
  const rows = Math.floor(data.length / (row + 1)), out = new Uint8Array(rows * row)
  for (let r = 0; r < rows; r++) {
    const type = data[r * (row + 1)], src = r * (row + 1) + 1, at = r * row
    for (let i = 0; i < row; i++) {
      const raw = data[src + i], left = i >= pixel ? out[at + i - pixel] : 0, up = r ? out[at - row + i] : 0, corner = r && i >= pixel ? out[at - row + i - pixel] : 0
      let v: number
      if (type === 0) v = raw
      else if (type === 1) v = raw + left
      else if (type === 2) v = raw + up
      else if (type === 3) v = raw + ((left + up) >> 1)
      else if (type === 4) { const p = left + up - corner, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner); v = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : corner) }
      else return fallback(unsupported, msg('redaction.stream.unknownPngPredictor'))
      out[at + i] = v & 255
    }
  }
  return out
}

/** The filters of a stream with their parameters, outermost first. */
export function filterChain(stream: PDFRawStream): { name: string; param?: PDFDict }[] {
  const params = listOf(stream.dict.lookup(PDFName.of('DecodeParms')), stream.dict)
  return filtersOf(stream).map((name, i) => ({ name, param: params[i] instanceof PDFDict ? params[i] as PDFDict : undefined }))
}

/** Applies one general (non-image) filter: Flate with predictor, ASCIIHex, ASCII85; anything else falls back. */
export function applyFilter(bytes: Uint8Array, name: string, param: PDFDict | undefined, limit: number, unsupported: FallbackReason): Uint8Array {
  if (name === 'FlateDecode' || name === 'Fl') { const raw = inflate(bytes, limit); return param ? unpredict(raw, param, unsupported) : raw }
  if (name === 'ASCIIHexDecode' || name === 'AHx') return asciiHex(bytes)
  if (name === 'ASCII85Decode' || name === 'A85') return ascii85(bytes)
  return fallback(unsupported, msg('redaction.stream.filter', name))
}

/** Runs `step` and maps size and damage errors onto the fallback reasons. */
export function bounded<T>(step: () => T, tooLarge: FallbackReason, unsupported: FallbackReason): T {
  try { return step() } catch (error) {
    if (error instanceof TooLarge) fallback(tooLarge, msg('redaction.stream.tooLarge'))
    if (error instanceof Fallback) throw error
    return fallback(unsupported, msg('redaction.stream.damaged'))
  }
}

/** Decodes Flate (with PNG/TIFF predictors), ASCIIHex and ASCII85; everything else falls back with `unsupported`. */
export function decode(stream: PDFRawStream, limit: number, tooLarge: FallbackReason, unsupported: FallbackReason): Uint8Array {
  const dict = stream.dict
  if (dict.has(PDFName.of('F'))) fallback(unsupported, msg('redaction.stream.refersExternalFile'))
  const bytes = bounded(() => {
    let out: Uint8Array = stream.contents
    for (const { name, param } of filterChain(stream)) {
      out = applyFilter(out, name, param, limit, unsupported)
      if (out.length > limit) throw new TooLarge()
    }
    return out
  }, tooLarge, unsupported)
  return bytes
}

export function latin1(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return text
}
export const bytesOf = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0) & 255)
