/**
 * Image XObjects under an area: the touched pixels get the fill colour in a copy,
 * written losslessly as Flate. Reads Flate (with predictors), ASCIIHex/85 and DCT
 * (decoded once with the pdf.js decoder; there is no JPEG encoder, so the copy is
 * Flate), DeviceGray/RGB/CMYK, Cal*, ICCBased, Indexed, 1–16 bit, Decode arrays,
 * stencil masks, SMask and explicit masks. Anything else falls back with `image-filter`.
 */
import { JpegImage } from 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs'
import { PDFArray, PDFBool, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString, type PDFDict, type PDFObject, type PDFRef } from 'pdf-lib'
import { inverse, map, overlaps, type Box, type Matrix } from './removeGeometry'
import { fallback } from './removePlan'
import { applyFilter, bounded, decode, filterChain } from './removeStreams'
import { msg, type Msg } from '../../i18n'
import { nameOf } from '../sourceText/bytes'

/** `wide`: the box as far as pixels are painted, where the area was cut short of a neighbouring line. */
export interface AreaBox { box: Box; fill: 'black' | 'white'; wide?: Box }
type Base = { kind: 'gray' | 'rgb' | 'cmyk'; n: number }
type Space = Base | { kind: 'indexed'; n: 1; base: Base; hival: number; lookup: Uint8Array }
interface Raster { width: number; height: number; n: number; bpc: number; rowBytes: number; data: Uint8Array }

const SKIP = new Set(['Length', 'Filter', 'DecodeParms', 'DL', 'Alternates', 'OPI', 'Metadata', 'SMask', 'Mask'])
const IMAGE_LIMIT = 256 * 1024 * 1024
const FILL: Record<Base['kind'], Record<AreaBox['fill'], number[]>> = {
  gray: { black: [0], white: [1] }, rgb: { black: [0, 0, 0], white: [1, 1, 1] }, cmyk: { black: [0, 0, 0, 1], white: [0, 0, 0, 0] },
}
const unsupported = (detail: Msg): never => fallback('image-filter', detail)

export const unitSquare = (ctm: Matrix) => [map(ctm, 0, 0), map(ctm, 1, 0), map(ctm, 1, 1), map(ctm, 0, 1)]

const numberOf = (value: PDFObject | undefined) => value instanceof PDFNumber ? value.asNumber() : undefined
export function baseSpace(value: PDFObject | undefined, dict: PDFDict): Base | undefined {
  const plain = nameOf(value)
  if (plain === 'DeviceGray' || plain === 'G' || plain === 'CalGray') return { kind: 'gray', n: 1 }
  if (plain === 'DeviceRGB' || plain === 'RGB' || plain === 'CalRGB') return { kind: 'rgb', n: 3 }
  if (plain === 'DeviceCMYK' || plain === 'CMYK') return { kind: 'cmyk', n: 4 }
  if (!(value instanceof PDFArray)) return undefined
  const family = nameOf(dict.context.lookup(value.get(0)))
  if (family === 'CalGray') return { kind: 'gray', n: 1 }
  if (family === 'CalRGB') return { kind: 'rgb', n: 3 }
  if (family === 'ICCBased') {
    const profile = dict.context.lookup(value.get(1)), n = profile instanceof PDFRawStream ? numberOf(profile.dict.lookup(PDFName.of('N'))) : undefined
    return n === 1 ? { kind: 'gray', n } : n === 3 ? { kind: 'rgb', n } : n === 4 ? { kind: 'cmyk', n } : undefined
  }
  return undefined
}
function colorSpace(value: PDFObject | undefined, dict: PDFDict): Space {
  const base = baseSpace(value, dict)
  if (base) return base
  if (value instanceof PDFArray && ['Indexed', 'I'].includes(nameOf(dict.context.lookup(value.get(0))) ?? '')) {
    const inner = baseSpace(dict.context.lookup(value.get(1)), dict), hival = numberOf(dict.context.lookup(value.get(2))), table = dict.context.lookup(value.get(3))
    const lookup = table instanceof PDFString || table instanceof PDFHexString ? table.asBytes() : table instanceof PDFRawStream ? decode(table, 1 << 20, 'image-filter', 'image-filter') : undefined
    if (inner && hival !== undefined && Number.isInteger(hival) && hival >= 0 && hival < 256 && lookup && lookup.length >= (hival + 1) * inner.n) return { kind: 'indexed', n: 1, base: inner, hival, lookup: lookup.slice(0, (hival + 1) * inner.n) }
  }
  return unsupported(msg('redaction.image.appCannotRedactThisColourSpace'))
}

/** The image samples; DCT may only be the last filter and is decoded once. */
function decodeImage(stream: PDFRawStream, width: number, height: number, n: number): Uint8Array {
  if (stream.dict.has(PDFName.of('F'))) unsupported(msg('redaction.image.refersExternalFile'))
  const chain = filterChain(stream)
  return bounded(() => {
    let bytes: Uint8Array = stream.contents
    chain.forEach(({ name, param }, i) => {
      if (name === 'DCTDecode' || name === 'DCT') {
        if (i !== chain.length - 1) unsupported(msg('redaction.image.dctNotLastFilter'))
        const transform = numberOf(param?.lookup(PDFName.of('ColorTransform')))
        const jpeg = new JpegImage(transform === undefined ? undefined : { colorTransform: transform })
        jpeg.parse(bytes)
        if (jpeg.width !== width || jpeg.height !== height || jpeg.numComponents !== n) unsupported(msg('redaction.image.jpegDoesNotMatchImageDetails'))
        bytes = Uint8Array.from(jpeg.getData({ width, height, forceRGB: false, isSourcePDF: true }))
      } else bytes = applyFilter(bytes, name, param, IMAGE_LIMIT, 'image-filter')
    })
    return bytes
  }, 'image-filter', 'image-filter')
}
const isDct = (stream: PDFRawStream) => filterChain(stream).some(f => f.name === 'DCTDecode' || f.name === 'DCT')

function raster(stream: PDFRawStream, n: number, bpc: number): Raster {
  const dict = stream.dict, width = numberOf(dict.lookup(PDFName.of('Width'))) ?? 0, height = numberOf(dict.lookup(PDFName.of('Height'))) ?? 0
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || ![1, 2, 4, 8, 16].includes(bpc)) return unsupported(msg('redaction.image.hasInvalidDimensions'))
  const rowBytes = Math.ceil(width * n * bpc / 8)
  if (rowBytes * height > IMAGE_LIMIT) return unsupported(msg('redaction.image.tooLarge'))
  if (isDct(stream) && bpc !== 8) unsupported(msg('redaction.image.jpegWithThisBitDepth'))
  const decoded = decodeImage(stream, width, height, n)
  if (decoded.length < rowBytes * height) return unsupported(msg('redaction.image.hasTooLittleData'))
  return { width, height, n, bpc, rowBytes, data: decoded.slice(0, rowBytes * height) }
}
function setSample(r: Raster, i: number, j: number, k: number, value: number) {
  const bit = (i * r.n + k) * r.bpc, at = j * r.rowBytes + (bit >> 3)
  if (r.bpc === 8) r.data[at] = value
  else if (r.bpc === 16) { r.data[at] = value >> 8; r.data[at + 1] = value & 255 }
  else { const shift = 8 - r.bpc - (bit & 7), mask = ((1 << r.bpc) - 1) << shift; r.data[at] = (r.data[at] & ~mask) | ((value << shift) & mask) }
}

/** Pixels (row 0 at the top) whose square overlaps the box. */
function eachPixel(width: number, height: number, ctm: Matrix, box: Box, visit: (i: number, j: number) => void) {
  const inv = inverse(ctm)
  if (!inv) return unsupported(msg('redaction.image.squeezedIntoLine'))
  const unit = [map(inv, box.x0, box.y0), map(inv, box.x1, box.y0), map(inv, box.x1, box.y1), map(inv, box.x0, box.y1)]
  const us = unit.map(p => p[0]), vs = unit.map(p => p[1])
  const i0 = Math.max(0, Math.floor(Math.min(...us) * width) - 1), i1 = Math.min(width, Math.ceil(Math.max(...us) * width) + 1)
  const j0 = Math.max(0, Math.floor((1 - Math.max(...vs)) * height) - 1), j1 = Math.min(height, Math.ceil((1 - Math.min(...vs)) * height) + 1)
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const u0 = i / width, u1 = (i + 1) / width, v0 = 1 - (j + 1) / height, v1 = 1 - j / height
    if (overlaps([map(ctm, u0, v0), map(ctm, u1, v0), map(ctm, u1, v1), map(ctm, u0, v1)], box)) visit(i, j)
  }
}

/** The sample whose decoded value is `target` exactly (within a millionth), or a fallback. */
function sampleFor(target: number, dmin: number, dmax: number, bpc: number, round = false) {
  const max = 2 ** bpc - 1
  if (!Number.isFinite(dmin) || !Number.isFinite(dmax) || dmin === dmax) return unsupported(msg('redaction.image.hasInvalidDecodeArray'))
  const sample = Math.round((target - dmin) * max / (dmax - dmin)), value = dmin + sample * (dmax - dmin) / max
  if (sample < 0 || sample > max || (round ? Math.round(value) !== target : Math.abs(value - target) > 1e-6)) return unsupported(msg('redaction.image.fillColourCannotShownInThis'))
  return sample
}
function decodeArray(dict: PDFDict, n: number, fallbackRange: [number, number]): number[] {
  const value = dict.lookup(PDFName.of('Decode'))
  if (value === undefined) return Array.from({ length: n }, () => fallbackRange).flat()
  const values = value instanceof PDFArray ? value.asArray().map(v => numberOf(dict.context.lookup(v)) ?? NaN) : []
  if (values.length < 2 * n || !values.every(Number.isFinite)) return unsupported(msg('redaction.image.hasInvalidDecodeArray'))
  return values
}
const toRgb = (base: Base, v: number[]) => base.kind === 'gray' ? [v[0], v[0], v[0]] : base.kind === 'rgb' ? v.slice(0, 3) : [(1 - v[0]) * (1 - v[3]), (1 - v[1]) * (1 - v[3]), (1 - v[2]) * (1 - v[3])]

/** A redacted copy of a mask (SMask: opaque in the area; stencil or explicit mask: one uniform value). */
function redactMask(mask: PDFRawStream, ctm: Matrix, touched: readonly AreaBox[], soft: boolean): PDFRef {
  const dict = mask.dict, stencil = !soft
  if (stencil && !(dict.lookup(PDFName.of('ImageMask')) instanceof PDFBool && (dict.lookup(PDFName.of('ImageMask')) as PDFBool).asBoolean())) unsupported(msg('redaction.image.maskNotStencil'))
  if (dict.has(PDFName.of('SMask')) || dict.has(PDFName.of('Mask'))) unsupported(msg('redaction.image.maskHasMaskOwn'))
  if (soft && baseSpace(dict.lookup(PDFName.of('ColorSpace')), dict)?.kind !== 'gray') unsupported(msg('redaction.content.softMaskNotGreyscale'))
  const bpc = stencil ? 1 : numberOf(dict.lookup(PDFName.of('BitsPerComponent'))) ?? 0, r = raster(mask, 1, bpc)
  const range = decodeArray(dict, 1, [0, 1]), value = stencil ? (range[0] === 0 ? 0 : 1) : sampleFor(1, range[0], range[1], bpc)
  for (const area of touched) eachPixel(r.width, r.height, ctm, area.box, (i, j) => setSample(r, i, j, 0, value))
  return register(dict, r.data, {})
}
function register(dict: PDFDict, data: Uint8Array, extra: Record<string, PDFObject>): PDFRef {
  const entries: Record<string, PDFObject> = {}
  for (const [key, value] of dict.entries()) if (!SKIP.has(key.decodeText())) entries[key.decodeText()] = value
  return dict.context.register(dict.context.flateStream(data, { ...entries, ...extra }))
}

/** What is painted into pixels, in order: first as far as `wide`, then the areas themselves, so none lies under another's margin. */
export const pixelBoxes = (areas: readonly AreaBox[]): AreaBox[] => [...areas.flatMap(({ wide, fill }) => wide ? [{ box: wide, fill }] : []), ...areas]

/** A redacted copy of the image, or undefined when no area touches it. */
export function redactImage(stream: PDFRawStream, ctm: Matrix, areas: readonly AreaBox[]): PDFRef | undefined {
  const touched = pixelBoxes(areas).filter(a => overlaps(unitSquare(ctm), a.box))
  if (!touched.length) return undefined
  const dict = stream.dict, get = (key: string) => dict.lookup(PDFName.of(key))
  if (dict.has(PDFName.of('SMaskInData')) && numberOf(get('SMaskInData')) !== 0) unsupported(msg('redaction.image.carriesMaskInData'))
  const extra: Record<string, PDFObject> = {}
  const imageMask = get('ImageMask')
  if (imageMask instanceof PDFBool && imageMask.asBoolean()) {
    // A stencil paints where its sample is "painted"; in the area it paints nothing.
    const r = raster(stream, 1, 1), range = decodeArray(dict, 1, [0, 1]), clear = range[0] === 0 ? 1 : 0
    for (const area of touched) eachPixel(r.width, r.height, ctm, area.box, (i, j) => setSample(r, i, j, 0, clear))
    return register(dict, r.data, extra)
  }
  const space = colorSpace(get('ColorSpace'), dict), bpc = numberOf(get('BitsPerComponent')) ?? (isDct(stream) ? 8 : 0)
  const r = raster(stream, space.n, bpc), max = 2 ** bpc - 1
  if (isDct(stream)) extra.BitsPerComponent = PDFNumber.of(8)
  const fills = new Map<AreaBox['fill'], number[]>()
  for (const fill of new Set(touched.map(a => a.fill))) {
    if (space.kind !== 'indexed') {
      const range = decodeArray(dict, space.n, [0, 1])
      fills.set(fill, FILL[space.kind][fill].map((t, k) => sampleFor(t, range[2 * k], range[2 * k + 1], bpc)))
      continue
    }
    const want = toRgb(space.base, FILL[space.base.kind][fill]), bn = space.base.n
    let index = -1
    for (let e = 0; e <= space.hival && index < 0; e++) if (toRgb(space.base, Array.from(space.lookup.subarray(e * bn, e * bn + bn), b => b / 255)).every((v, k) => Math.abs(v - want[k]) <= 0.5 / 255)) index = e
    if (index < 0) {
      if (space.hival + 1 > Math.min(255, max)) unsupported(msg('redaction.image.colourTableHasNoRoomFor'))
      space.hival += 1
      space.lookup = Uint8Array.from([...space.lookup, ...FILL[space.base.kind][fill].map(v => Math.round(v * 255))])
      index = space.hival
      extra.ColorSpace = dict.context.obj([PDFName.of('Indexed'), dict.lookup(PDFName.of('ColorSpace'), PDFArray).get(1), PDFNumber.of(space.hival), PDFHexString.of(Array.from(space.lookup, b => b.toString(16).padStart(2, '0')).join(''))])
    }
    const range = decodeArray(dict, 1, [0, max])
    fills.set(fill, [sampleFor(index, range[0], range[1], bpc, true)])
  }
  for (const area of touched) {
    const values = fills.get(area.fill)!
    eachPixel(r.width, r.height, ctm, area.box, (i, j) => values.forEach((v, k) => setSample(r, i, j, k, v)))
  }
  const smask = get('SMask'), mask = get('Mask')
  if (smask instanceof PDFRawStream) extra.SMask = redactMask(smask, ctm, touched, true)
  else if (smask !== undefined && nameOf(smask) !== 'None') unsupported(msg('redaction.content.softMaskCannotRead'))
  if (mask instanceof PDFRawStream) extra.Mask = redactMask(mask, ctm, touched, false)
  else if (mask instanceof PDFArray) extra.Mask = mask
  else if (mask !== undefined) unsupported(msg('redaction.image.maskCannotRead'))
  return register(dict, r.data, extra)
}
