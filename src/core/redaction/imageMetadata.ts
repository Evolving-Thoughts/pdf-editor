/**
 * What a photo or logo says about itself. A JPEG carries text beside its pixels (file names, authors, places,
 * a small preview of the picture before it was edited), which may repeat what is redacted on the page.
 * Pixels, colour profile and Adobe's colour marker stay, so the picture looks the same.
 */
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'

/** JFIF (APP0), colour profile (APP2) and Adobe's colour transform (APP14) say how to read the pixels. */
const NEEDED = new Set([0xe0, 0xe2, 0xee])

/** The JPEG without its descriptions; `undefined` when there are none or its structure is not the expected one. */
export function withoutJpegMetadata(bytes: Uint8Array): Uint8Array | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined
  const kept: Uint8Array[] = [bytes.subarray(0, 2)]
  let at = 2, dropped = false
  for (;;) {
    if (bytes[at] !== 0xff) return undefined
    const marker = bytes[at + 1]
    // From the first scan on everything is picture data.
    if (marker === 0xda) break
    const end = at + 2 + (bytes[at + 2] << 8 | bytes[at + 3])
    if (marker === undefined || marker < 0xc0 || marker === 0xff || !(end > at + 3) || end > bytes.length) return undefined
    if (marker === 0xfe || marker >= 0xe0 && marker <= 0xef && !NEEDED.has(marker)) dropped = true
    else kept.push(bytes.subarray(at, end))
    at = end
  }
  if (!dropped) return undefined
  kept.push(bytes.subarray(at))
  const out = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of kept) { out.set(part, offset); offset += part.length }
  return out
}

/** The file with every JPEG image freed of its descriptions; the same bytes when there is nothing to do. */
export async function cleanImages(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  let changed = false
  for (const [ref, object] of [...doc.context.enumerateIndirectObjects()]) {
    if (!(object instanceof PDFRawStream)) continue
    const filter = object.dict.lookup(PDFName.of('Filter')), only = filter instanceof PDFArray ? filter.size() === 1 ? filter.lookup(0) : undefined : filter
    if (only !== PDFName.of('DCTDecode')) continue
    const clean = withoutJpegMetadata(object.contents)
    if (!clean) continue
    object.dict.set(PDFName.of('Length'), PDFNumber.of(clean.length))
    doc.context.assign(ref, PDFRawStream.of(object.dict, clean))
    changed = true
  }
  return changed ? doc.save({ useObjectStreams: false, updateFieldAppearances: false }) : bytes
}
