/** Bounded stream decoding for the redaction verifier (its own code path, synchronous, worker-safe). */
import { Inflate, Unzlib } from 'fflate'
import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFObject, type PDFRawStream } from 'pdf-lib'
import { MessageError, msg } from '../../i18n'

export class VerifyError extends MessageError {}
/** Filters whose output only an image decoder could read: the verifier keeps their raw bytes. */
const IMAGE_FILTERS = new Map([['DCTDecode', 'DCTDecode'], ['DCT', 'DCTDecode'], ['JPXDecode', 'JPXDecode'], ['JBIG2Decode', 'JBIG2Decode'], ['CCITTFaxDecode', 'CCITTFaxDecode'], ['CCF', 'CCITTFaxDecode']])
const STREAM_LIMIT = 256 * 1024 * 1024
interface Decoded { bytes: Uint8Array; imageFilter?: string }

function collect(push: (sink: (chunk: Uint8Array) => void) => void, limit: number) {
  const chunks: Uint8Array[] = []
  let total = 0
  push(chunk => { total += chunk.length; if (total > limit) throw new VerifyError(msg('redaction.stream.tooLargeForCheck')); chunks.push(chunk) })
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length }
  return out
}
function inflate(data: Uint8Array, limit: number) {
  const run = (Kind: typeof Unzlib | typeof Inflate) => collect(sink => {
    const stream = new Kind(chunk => sink(chunk))
    if (!data.length) stream.push(new Uint8Array(0), true)
    for (let at = 0; at < data.length; at += 65536) stream.push(data.subarray(at, at + 65536), at + 65536 >= data.length)
  }, limit)
  try { return run(Unzlib) } catch (error) {
    if (error instanceof VerifyError) throw error
    try { return run(Inflate) } catch (inner) { if (inner instanceof VerifyError) throw inner; throw new VerifyError(msg('redaction.stream.compressedDataStreamDamaged')) }
  }
}
function lzw(input: Uint8Array, limit: number, early: number) {
  const out: number[] = []
  let table: number[][] = [], width = 9, previous: number[] | undefined, buffer = 0, bits = 0
  const reset = () => { table = Array.from({ length: 258 }, (_, i) => (i < 256 ? [i] : [])); width = 9; previous = undefined }
  reset()
  for (const byte of input) {
    buffer = ((buffer << 8) | byte) >>> 0; bits += 8
    while (bits >= width) {
      const code = (buffer >>> (bits - width)) & ((1 << width) - 1)
      bits -= width
      if (code === 256) { reset(); continue }
      if (code === 257) return Uint8Array.from(out)
      let entry = table[code]
      if (!entry || (code >= 258 && !entry.length)) {
        if (!previous || code !== table.length) throw new VerifyError(msg('redaction.stream.lzwDataStreamDamaged'))
        entry = [...previous, previous[0]]
      }
      for (const value of entry) out.push(value)
      if (out.length > limit) throw new VerifyError(msg('redaction.stream.tooLargeForCheck'))
      if (previous) table.push([...previous, entry[0]])
      previous = entry
      if (table.length + early >= 1 << width && width < 12) width++
    }
  }
  return Uint8Array.from(out)
}
function asciiHex(input: Uint8Array) {
  const out: number[] = []
  let high = -1
  for (const c of input) {
    if (c === 62) break
    if ([0, 9, 10, 12, 13, 32].includes(c)) continue
    const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1
    if (v < 0) throw new VerifyError(msg('redaction.stream.asciihexDataStreamDamaged'))
    if (high < 0) high = v; else { out.push((high << 4) | v); high = -1 }
  }
  if (high >= 0) out.push(high << 4)
  return Uint8Array.from(out)
}
function ascii85(input: Uint8Array) {
  const out: number[] = []
  let group: number[] = []
  const flush = (count: number) => { let value = 0; for (let i = 0; i < 5; i++) value = value * 85 + (group[i] ?? 84); for (let i = 0; i < count - 1; i++) out.push(Math.floor(value / 256 ** (3 - i)) & 255); group = [] }
  for (const c of input) {
    if (c === 126) break
    if (c <= 32) continue
    if (c === 122 && !group.length) { out.push(0, 0, 0, 0); continue }
    if (c < 33 || c > 117) throw new VerifyError(msg('redaction.stream.ascii85DataStreamDamaged'))
    group.push(c - 33)
    if (group.length === 5) flush(5)
  }
  if (group.length) flush(group.length)
  return Uint8Array.from(out)
}
function runLength(input: Uint8Array, limit: number) {
  const out: number[] = []
  for (let i = 0; i < input.length;) {
    const n = input[i++]
    if (n === 128) break
    if (n < 128) { for (let k = 0; k <= n && i < input.length; k++) out.push(input[i++]) } else { const v = input[i++]; for (let k = 0; k < 257 - n; k++) out.push(v) }
    if (out.length > limit) throw new VerifyError(msg('redaction.stream.tooLargeForCheck'))
  }
  return Uint8Array.from(out)
}
const num = (dict: PDFDict | undefined, key: string, fallback: number) => { const v = dict?.lookup(PDFName.of(key)); return v instanceof PDFNumber ? v.asNumber() : fallback }
function predict(data: Uint8Array, params: PDFDict | undefined) {
  const predictor = num(params, 'Predictor', 1)
  if (predictor === 1) return data
  const colors = num(params, 'Colors', 1), bpc = num(params, 'BitsPerComponent', 8), columns = num(params, 'Columns', 1)
  if (![1, 2, 4, 8, 16].includes(bpc) || colors < 1 || colors > 32 || columns < 1) throw new VerifyError(msg('redaction.stream.unsupportedPredictorInDataStream'))
  const rowLength = Math.ceil(colors * bpc * columns / 8), bpp = Math.max(1, Math.ceil(colors * bpc / 8))
  if (predictor === 2) {
    if (bpc !== 8) throw new VerifyError(msg('redaction.stream.unsupportedTiffPredictor'))
    const out = Uint8Array.from(data)
    for (let row = 0; row * rowLength < out.length; row++) for (let i = row * rowLength + colors; i < Math.min(out.length, (row + 1) * rowLength); i++) out[i] = (out[i] + out[i - colors]) & 255
    return out
  }
  if (predictor < 10 || predictor > 15) throw new VerifyError(msg('redaction.stream.unsupportedPredictorInDataStream'))
  const rows = Math.floor(data.length / (rowLength + 1)), out = new Uint8Array(rows * rowLength)
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLength + 1)], src = r * (rowLength + 1) + 1, dst = r * rowLength
    for (let i = 0; i < rowLength; i++) {
      const raw = data[src + i], left = i >= bpp ? out[dst + i - bpp] : 0, up = r ? out[dst - rowLength + i] : 0, corner = r && i >= bpp ? out[dst - rowLength + i - bpp] : 0
      let value: number
      if (type === 0) value = raw
      else if (type === 1) value = raw + left
      else if (type === 2) value = raw + up
      else if (type === 3) value = raw + ((left + up) >> 1)
      else if (type === 4) { const p = left + up - corner, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - corner); value = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : corner) }
      else throw new VerifyError(msg('redaction.stream.pngPredictorFilterDamaged'))
      out[dst + i] = value & 255
    }
  }
  return out
}
const listOf = (value: PDFObject | undefined, dict: PDFDict) => value instanceof PDFArray ? value.asArray().map(v => dict.context.lookup(v)) : value === undefined ? [] : [value]

/** Decodes a stream; stops before an image-only filter and returns the bytes up to there. Throws `VerifyError` for anything else it cannot read. */
export function decodeStream(stream: PDFRawStream, limit = STREAM_LIMIT): Decoded {
  const dict = stream.dict
  if (dict.has(PDFName.of('F'))) throw new VerifyError(msg('redaction.stream.refersExternalFile'))
  const filters = listOf(dict.lookup(PDFName.of('Filter')), dict), params = listOf(dict.lookup(PDFName.of('DecodeParms')), dict)
  if (filters.length > 8) throw new VerifyError(msg('redaction.stream.tooManyFiltersInDataStream'))
  let bytes: Uint8Array = stream.contents
  for (let i = 0; i < filters.length; i++) {
    const filter = filters[i], param = params[i] instanceof PDFDict ? params[i] as PDFDict : undefined
    if (!(filter instanceof PDFName)) throw new VerifyError(msg('redaction.stream.hasInvalidFilter'))
    const name = filter.decodeText()
    const image = IMAGE_FILTERS.get(name)
    if (image) { if (i !== filters.length - 1) throw new VerifyError(msg('redaction.stream.imageFilterNotAtEndFilter')); return { bytes, imageFilter: image } }
    if (name === 'FlateDecode' || name === 'Fl') bytes = predict(inflate(bytes, limit), param)
    else if (name === 'LZWDecode' || name === 'LZW') bytes = predict(lzw(bytes, limit, num(param, 'EarlyChange', 1)), param)
    else if (name === 'ASCIIHexDecode' || name === 'AHx') bytes = asciiHex(bytes)
    else if (name === 'ASCII85Decode' || name === 'A85') bytes = ascii85(bytes)
    else if (name === 'RunLengthDecode' || name === 'RL') bytes = runLength(bytes, limit)
    else throw new VerifyError(msg('redaction.stream.unsupportedFilter', name))
    if (bytes.length > limit) throw new VerifyError(msg('redaction.stream.tooLargeForCheck'))
  }
  return { bytes }
}
/** Bytes as a string of char codes 0–255 (what the content lexer reads). */
export function latin1(bytes: Uint8Array) {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return text
}
