/** Image pixel check: inside an area only the fill colour is allowed; masks must be uniform there. */
import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFObject } from 'pdf-lib'
import { apply, hits, invert, type Box, type Matrix } from './geometry'
import { nameOf, numberOf, numbers } from './fonts'
import { decodeStream, VerifyError } from './streams'
import type { ScopedArea } from './types'
import { msg } from '../../i18n'

type Space = { kind: 'gray' | 'rgb' | 'cmyk'; n: number } | { kind: 'indexed'; n: 1; base: Space; hival: number; lookup: Uint8Array }
interface Samples { width: number; height: number; bpc: number; n: number; data: Uint8Array; rowBytes: number; decode: number[]; space?: Space; stencil: boolean }
export type Rgb = readonly [number, number, number]
interface ImageProblem { reason: 'pixels' | 'mask' | 'undecodable'; pixels?: number; detail?: string }

function space(value: PDFObject | undefined, dict: PDFDict): Space {
  const plain = nameOf(value)
  if (plain === 'DeviceGray' || plain === 'G' || plain === 'CalGray') return { kind: 'gray', n: 1 }
  if (plain === 'DeviceRGB' || plain === 'RGB' || plain === 'CalRGB') return { kind: 'rgb', n: 3 }
  if (plain === 'DeviceCMYK' || plain === 'CMYK') return { kind: 'cmyk', n: 4 }
  if (value instanceof PDFArray) {
    const family = nameOf(dict.context.lookup(value.get(0)))
    if (family === 'CalGray') return { kind: 'gray', n: 1 }
    if (family === 'CalRGB') return { kind: 'rgb', n: 3 }
    if (family === 'ICCBased') {
      const profile = dict.context.lookup(value.get(1)), n = profile instanceof PDFRawStream ? numberOf(profile.dict.lookup(PDFName.of('N'))) : undefined
      if (n === 1) return { kind: 'gray', n: 1 }
      if (n === 3) return { kind: 'rgb', n: 3 }
      if (n === 4) return { kind: 'cmyk', n: 4 }
    }
    if (family === 'Indexed' || family === 'I') {
      const base = space(dict.context.lookup(value.get(1)), dict), hival = numberOf(dict.context.lookup(value.get(2))), table = dict.context.lookup(value.get(3))
      let lookup: Uint8Array | undefined
      if (table instanceof PDFString || table instanceof PDFHexString) lookup = table.asBytes()
      else if (table instanceof PDFRawStream) { const decoded = decodeStream(table, 1 << 20); if (!decoded.imageFilter) lookup = decoded.bytes }
      if (base.kind !== 'indexed' && hival !== undefined && hival >= 0 && hival < 256 && lookup && lookup.length >= (hival + 1) * base.n) return { kind: 'indexed', n: 1, base, hival, lookup }
    }
  }
  throw new VerifyError(msg('redaction.image.unsupportedColourSpace', plain ?? (value instanceof PDFArray ? nameOf(dict.context.lookup(value.get(0))) : '?')))
}
function samples(stream: PDFRawStream, forceGray = false): Samples {
  const dict = stream.dict, width = numberOf(dict.lookup(PDFName.of('Width'))) ?? 0, height = numberOf(dict.lookup(PDFName.of('Height'))) ?? 0
  const stencil = dict.lookup(PDFName.of('ImageMask')) instanceof PDFBool && (dict.lookup(PDFName.of('ImageMask')) as PDFBool).asBoolean()
  const bpc = stencil ? 1 : numberOf(dict.lookup(PDFName.of('BitsPerComponent'))) ?? 8
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 128_000_000 || ![1, 2, 4, 8, 16].includes(bpc)) throw new VerifyError(msg('redaction.image.hasInvalidDimensions'))
  const decoded = decodeStream(stream)
  if (decoded.imageFilter) throw new VerifyError(msg('redaction.image.checkCannotDecodeImageFilter', decoded.imageFilter))
  const cs = stencil ? undefined : forceGray ? { kind: 'gray' as const, n: 1 } : space(dict.lookup(PDFName.of('ColorSpace')), dict)
  const n = cs?.n ?? 1, rowBytes = Math.ceil(width * n * bpc / 8)
  if (decoded.bytes.length < rowBytes * height) throw new VerifyError(msg('redaction.image.hasTooLittleData'))
  const max = 2 ** bpc - 1, decode = numbers(dict, 'Decode') ?? (cs?.kind === 'indexed' ? [0, max] : Array.from({ length: n }, () => [0, 1]).flat())
  if (decode.length < 2 * n || !decode.every(Number.isFinite)) throw new VerifyError(msg('redaction.image.hasInvalidDecodeArray'))
  return { width, height, bpc, n, data: decoded.bytes, rowBytes, decode, space: cs, stencil }
}
function raw(s: Samples, i: number, j: number, k: number) {
  const bit = (i * s.n + k) * s.bpc, row = j * s.rowBytes
  if (s.bpc === 8) return s.data[row + (bit >> 3)]
  if (s.bpc === 16) return (s.data[row + (bit >> 3)] << 8) | s.data[row + (bit >> 3) + 1]
  return (s.data[row + (bit >> 3)] >> (8 - s.bpc - (bit & 7))) & ((1 << s.bpc) - 1)
}
const component = (s: Samples, i: number, j: number, k: number) => s.decode[2 * k] + raw(s, i, j, k) * (s.decode[2 * k + 1] - s.decode[2 * k]) / (2 ** s.bpc - 1)
function rgb(cs: Space, values: number[]): Rgb {
  if (cs.kind === 'indexed') {
    const index = Math.max(0, Math.min(cs.hival, Math.round(values[0])))
    return rgb(cs.base, Array.from({ length: cs.base.n }, (_, k) => cs.lookup[index * cs.base.n + k] / 255))
  }
  if (cs.kind === 'gray') return [values[0], values[0], values[0]]
  if (cs.kind === 'rgb') return [values[0], values[1], values[2]]
  const [c, m, y, k] = values
  return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
}
const matchesFill = (color: Rgb | undefined, fill: ScopedArea['fill']) => !!color && color.every(v => fill === 'black' ? v <= 0.5 / 255 : v >= 1 - 0.5 / 255)

/** Calls `visit` for every pixel (row 0 at the top) whose square overlaps the box. */
function eachPixel(width: number, height: number, ctm: Matrix, box: Box, visit: (i: number, j: number) => void) {
  const inv = invert(ctm)
  if (!inv) return
  const unit = [apply(inv, box.x0, box.y0), apply(inv, box.x1, box.y0), apply(inv, box.x1, box.y1), apply(inv, box.x0, box.y1)]
  const u0 = Math.min(...unit.map(p => p[0])), u1 = Math.max(...unit.map(p => p[0])), v0 = Math.min(...unit.map(p => p[1])), v1 = Math.max(...unit.map(p => p[1]))
  const i0 = Math.max(0, Math.floor(u0 * width)), i1 = Math.min(width, Math.ceil(u1 * width)), j0 = Math.max(0, Math.floor((1 - v1) * height)), j1 = Math.min(height, Math.ceil((1 - v0) * height))
  const straight = Math.abs(ctm[1]) < 1e-9 && Math.abs(ctm[2]) < 1e-9
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const a = apply(ctm, i / width, 1 - (j + 1) / height), c = apply(ctm, (i + 1) / width, 1 - j / height)
    if (straight ? Math.min(a[0], c[0]) < box.x1 && Math.max(a[0], c[0]) > box.x0 && Math.min(a[1], c[1]) < box.y1 && Math.max(a[1], c[1]) > box.y0 : hits([a, apply(ctm, (i + 1) / width, 1 - (j + 1) / height), c, apply(ctm, i / width, 1 - j / height)], box)) visit(i, j)
  }
}
function uniform(s: Samples, ctm: Matrix, areas: readonly ScopedArea[]) {
  let first: number | undefined, mixed = 0
  for (const area of areas) eachPixel(s.width, s.height, ctm, area.box, (i, j) => { const v = raw(s, i, j, 0); if (first === undefined) first = v; else if (v !== first) mixed++ })
  return { mixed, value: first }
}
const unitSquare = (ctm: Matrix) => [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 1, 1), apply(ctm, 0, 1)]
export const imageHits = (ctm: Matrix, areas: readonly ScopedArea[]) => areas.filter(a => hits(unitSquare(ctm), a.box))

/** Checks an image XObject drawn with `ctm` against the areas it overlaps; `fill` is the current fill colour (stencil masks paint with it). */
export function inspectImage(stream: PDFRawStream, ctm: Matrix, areas: readonly ScopedArea[], fill: Rgb | undefined): ImageProblem | undefined {
  const relevant = imageHits(ctm, areas)
  if (!relevant.length) return undefined
  try {
    const s = samples(stream)
    if (s.stencil) {
      const painted = s.decode[0] === 0 ? 0 : 1, { mixed, value } = uniform(s, ctm, relevant)
      if (mixed) return { reason: 'mask', pixels: mixed }
      if (value === painted && relevant.some(a => !matchesFill(fill, a.fill))) return { reason: 'pixels', detail: 'Schablone in anderer Farbe' }
      return undefined
    }
    let bad = 0
    for (const area of relevant) eachPixel(s.width, s.height, ctm, area.box, (i, j) => { if (!matchesFill(rgb(s.space!, Array.from({ length: s.n }, (_, k) => component(s, i, j, k))), area.fill)) bad++ })
    if (bad) return { reason: 'pixels', pixels: bad }
    for (const key of ['SMask', 'Mask']) {
      const mask = stream.dict.lookup(PDFName.of(key))
      if (!(mask instanceof PDFRawStream)) continue
      const m = samples(mask, key === 'SMask'), { mixed } = uniform(m, ctm, relevant)
      if (mixed) return { reason: 'mask', pixels: mixed }
    }
    for (const alternate of [stream.dict.lookup(PDFName.of('Alternates'))].filter((a): a is PDFArray => a instanceof PDFArray)) if (alternate.size()) return { reason: 'undecodable', detail: 'Bild mit Alternativbildern' }
    return undefined
  } catch (error) {
    return { reason: 'undecodable', detail: error instanceof Error ? error.message : String(error) }
  }
}
