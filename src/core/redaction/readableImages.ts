/**
 * Scans under an area whose encoding only the pdf.js decoders read (CCITT fax, JBIG2): the same pixels written as Flate, so
 * the remover can blacken them and the cross-check can read them. Both run synchronously, the decoders do not, so this runs
 * before. Whatever cannot be read stays as it is, and the page becomes an image as before.
 */
import { Jbig2Image } from 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs'
import { PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFObject, type PDFRef } from 'pdf-lib'
import { grow, pixelArea, userBox, type Box, type RemovalArea } from './removeGeometry'
import { applyFilter, filterChain } from './removeStreams'
import { imagesUnder } from './sharedObjects'

const key = PDFName.of
const LIMIT = 256 * 1024 * 1024
const FAX = new Set(['CCITTFaxDecode', 'CCF'])
/** Where the decoders' programs lie; the tests set another place. */
export interface DecoderPlace { wasmUrl: string; read?: (filename: string) => Promise<Uint8Array> }
let place: DecoderPlace | undefined
export function placeDecoders(next: DecoderPlace): void { place = next }

function decoder(): typeof Jbig2Image.instance {
  const { wasmUrl, read } = place ?? { wasmUrl: new URL(`${import.meta.env.BASE_URL}pdfjs/wasm/`, globalThis.location.href).href }
  Jbig2Image.setOptions({ useWasm: true, wasmUrl, useWorkerFetch: !read, handler: read ? { sendWithPromise: (_, { filename }) => read(filename) } : null })
  return Jbig2Image.instance
}

const number = (dict: PDFDict | undefined, name: string) => { const value = dict?.lookup(key(name)); return value instanceof PDFNumber ? value.asNumber() : undefined }
const flag = (dict: PDFDict | undefined, name: string) => { const value = dict?.lookup(key(name)); return value instanceof PDFBool && value.asBoolean() }
/** As a file of its own JBIG2 data starts with a header, which some programs leave in the PDF. */
const withoutHeader = (bytes: Uint8Array) => [0x97, 0x4a, 0x42, 0x32, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, n) => bytes[n] === byte) ? bytes.subarray(bytes[8] & 2 ? 9 : 13) : bytes

/** The pixels of a scan in one of these encodings, a bit each; undefined for every other image and what cannot be read. */
async function pixels(stream: PDFRawStream): Promise<Uint8Array | undefined> {
  const chain = filterChain(stream), last = chain.at(-1), width = number(stream.dict, 'Width'), height = number(stream.dict, 'Height')
  if (!last || !(FAX.has(last.name) || last.name === 'JBIG2Decode') || stream.dict.has(key('F'))) return undefined
  if (!width || !height || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return undefined
  const size = Math.ceil(width / 8) * height
  if (size > LIMIT || (number(stream.dict, 'BitsPerComponent') ?? 1) !== 1) return undefined
  try {
    let bytes: Uint8Array = stream.contents
    for (const { name, param } of chain.slice(0, -1)) bytes = applyFilter(bytes, name, param, LIMIT, 'image-filter')
    const { param } = last
    let decoded: Uint8Array
    if (FAX.has(last.name)) {
      const columns = number(param, 'Columns') ?? 1728
      if (columns !== width) return undefined
      decoded = await decoder().decode(bytes, width, height, null, { K: number(param, 'K') ?? 0, EndOfLine: flag(param, 'EndOfLine'), EncodedByteAlign: flag(param, 'EncodedByteAlign'), BlackIs1: flag(param, 'BlackIs1'), Columns: columns, Rows: number(param, 'Rows') ?? 0 })
    } else {
      const shared = param?.lookup(key('JBIG2Globals'))
      let globals: Uint8Array | null = null
      if (shared instanceof PDFRawStream) { globals = shared.contents; for (const { name, param: own } of filterChain(shared)) globals = applyFilter(globals, name, own, LIMIT, 'image-filter') }
      decoded = await decoder().decode(withoutHeader(bytes), width, height, globals && withoutHeader(globals))
    }
    return decoded.length >= size ? Uint8Array.from(decoded.subarray(0, size)) : undefined
  } catch { return undefined }
}

/** The file with the scans under the areas readable; the same bytes when there is none. */
export async function withReadableImages(bytes: Uint8Array, areas: readonly RemovalArea[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), { context } = doc, box = (r: { x: number; y: number; width: number; height: number }): Box => ({ x0: r.x, y0: r.y, x1: r.x + r.width, y1: r.y + r.height })
  const found = new Set<PDFRawStream>()
  for (const index of new Set(areas.map(area => area.pageIndex))) {
    const page = doc.getPages()[index]
    if (!page) continue
    const boxes = areas.filter(area => area.pageIndex === index).map(area => grow(userBox(pixelArea(area), page.node, box(page.getMediaBox()), box(page.getCropBox()), page.getRotation().angle), 1))
    try { for (const image of imagesUnder(page, boxes)) found.add(image) } catch { /* The remover says why. */ }
  }
  for (const image of [...found]) for (const mask of ['SMask', 'Mask']) { const own = image.dict.lookup(key(mask)); if (own instanceof PDFRawStream) found.add(own) }
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, n) => byte === b[n])
  const streams = context.enumerateIndirectObjects().flatMap(([ref, object]) => object instanceof PDFRawStream ? [{ ref, object }] : [])
  const plain: { ref: PDFRef; image: PDFRawStream; data: Uint8Array }[] = []
  for (const image of found) {
    const data = await pixels(image)
    if (!data) continue
    // The check that no original stays compares data. Second objects with the same data have to become the same pixels with
    // it; where one reads them in another way, all stay as they are, and every page that shows one becomes an image.
    const twins = streams.filter(({ object }) => same(object.contents, image.contents)), read = await Promise.all(twins.map(({ object }) => object === image ? data : pixels(object)))
    if (read.every(own => own && same(own, data))) plain.push(...twins.map(({ ref, object }) => ({ ref, image: object, data })))
  }
  let changed = false
  for (const { ref, image, data } of plain) {
    const entries: Record<string, PDFObject> = {}
    for (const [name, value] of image.dict.entries()) if (!['Length', 'Filter', 'DecodeParms', 'DL'].includes(name.decodeText())) entries[name.decodeText()] = value
    context.assign(ref, context.flateStream(data, { ...entries, BitsPerComponent: PDFNumber.of(1) }))
    changed = true
  }
  return changed ? new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false })) : bytes
}
