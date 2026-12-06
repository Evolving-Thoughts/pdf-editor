/**
 * Image XObjects under an area, in the simplest form only (8-bit DeviceGray/RGB/CMYK,
 * uncompressed or Flate, no masks or Decode array): the touched pixels get the fill
 * colour in a copy. Everything else falls back with `image-filter`; T26.3 widens this.
 */
import { PDFBool, PDFName, PDFNumber, type PDFObject, type PDFRawStream, type PDFRef } from 'pdf-lib'
import { inverse, map, overlaps, type Box, type Matrix } from './removeGeometry'
import { fallback } from './removePlan'
import { decode, filtersOf } from './removeStreams'

export interface AreaBox { box: Box; fill: 'black' | 'white' }
const CHANNELS: Record<string, number> = { DeviceGray: 1, DeviceRGB: 3, DeviceCMYK: 4 }
const FILL: Record<number, Record<AreaBox['fill'], number[]>> = { 1: { black: [0], white: [255] }, 3: { black: [0, 0, 0], white: [255, 255, 255] }, 4: { black: [0, 0, 0, 255], white: [0, 0, 0, 0] } }
const SKIP = new Set(['Length', 'Filter', 'DecodeParms', 'DL'])
const IMAGE_LIMIT = 256 * 1024 * 1024

export const unitSquare = (ctm: Matrix) => [map(ctm, 0, 0), map(ctm, 1, 0), map(ctm, 1, 1), map(ctm, 0, 1)]

/** Pixels (row 0 at the top) whose square overlaps the box. */
function eachPixel(width: number, height: number, ctm: Matrix, box: Box, visit: (index: number) => void) {
  const inv = inverse(ctm)
  if (!inv) return fallback('image-filter', 'Ein Bild ist auf eine Linie zusammengedrückt.')
  const unit = [map(inv, box.x0, box.y0), map(inv, box.x1, box.y0), map(inv, box.x1, box.y1), map(inv, box.x0, box.y1)]
  const us = unit.map(p => p[0]), vs = unit.map(p => p[1])
  const i0 = Math.max(0, Math.floor(Math.min(...us) * width) - 1), i1 = Math.min(width, Math.ceil(Math.max(...us) * width) + 1)
  const j0 = Math.max(0, Math.floor((1 - Math.max(...vs)) * height) - 1), j1 = Math.min(height, Math.ceil((1 - Math.min(...vs)) * height) + 1)
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const u0 = i / width, u1 = (i + 1) / width, v0 = 1 - (j + 1) / height, v1 = 1 - j / height
    if (overlaps([map(ctm, u0, v0), map(ctm, u1, v0), map(ctm, u1, v1), map(ctm, u0, v1)], box)) visit(j * width + i)
  }
}

/** A redacted copy of the image, or undefined when no area touches it. */
export function redactImage(stream: PDFRawStream, ctm: Matrix, areas: readonly AreaBox[]): PDFRef | undefined {
  const touched = areas.filter(a => overlaps(unitSquare(ctm), a.box))
  if (!touched.length) return undefined
  const dict = stream.dict, get = (key: string) => dict.lookup(PDFName.of(key))
  const mask = get('ImageMask'), space = get('ColorSpace'), bits = get('BitsPerComponent'), width = get('Width'), height = get('Height')
  const channels = space instanceof PDFName ? CHANNELS[space.decodeText()] : undefined
  const filters = filtersOf(stream)
  if ((mask instanceof PDFBool && mask.asBoolean()) || !channels || !(bits instanceof PDFNumber) || bits.asNumber() !== 8
    || ['Decode', 'SMask', 'Mask', 'Alternates', 'SMaskInData'].some(key => dict.has(PDFName.of(key)))
    || filters.some(f => f !== 'FlateDecode' && f !== 'Fl') || filters.length > 1)
    return fallback('image-filter', 'Dieses Bild kann die App noch nicht genau schwärzen.')
  const w = width instanceof PDFNumber ? width.asNumber() : 0, h = height instanceof PDFNumber ? height.asNumber() : 0
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h * channels > IMAGE_LIMIT) return fallback('image-filter', 'Ein Bild hat ungültige Maße.')
  const decoded = decode(stream, IMAGE_LIMIT, 'image-filter', 'image-filter')
  if (decoded.length < w * h * channels) return fallback('image-filter', 'Ein Bild hat zu wenige Daten.')
  const data = decoded.slice(0, w * h * channels)
  for (const area of touched) {
    const color = FILL[channels][area.fill]
    eachPixel(w, h, ctm, area.box, index => data.set(color, index * channels))
  }
  const entries: Record<string, PDFObject> = {}
  for (const [key, value] of dict.entries()) if (!SKIP.has(key.decodeText())) entries[key.decodeText()] = value
  return dict.context.register(dict.context.flateStream(data, entries))
}
