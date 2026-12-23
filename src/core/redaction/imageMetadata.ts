/**
 * What a photo or logo says about itself. A JPEG carries text beside its pixels (file names, authors, places,
 * a small preview of the picture before it was edited), which may repeat what is redacted on the page.
 * Pixels, colour profile and Adobe's colour marker stay, so the picture looks the same.
 */
import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'

/** What says how to read the pixels, by its marker: JFIF (APP0), colour profile (APP2), Adobe's colour transform (APP14). */
const NEEDED: Record<number, string> = { 0xe0: 'JFIF\0', 0xe2: 'ICC_PROFILE\0', 0xee: 'Adobe' }
/** JFIF up to the size of its own preview, which goes. */
const JFIF_LENGTH = 18

/** The JPEG without its descriptions and previews; `undefined` when there are none or its structure is not the expected one. */
export function withoutJpegMetadata(bytes: Uint8Array): Uint8Array | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined
  const kept: Uint8Array[] = [bytes.subarray(0, 2)]
  let at = 2, dropped = false
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) return undefined
    const marker = bytes[at + 1]
    // Behind the end of the picture cameras put more pictures and notes.
    if (marker === 0xd9) { kept.push(bytes.subarray(at, at + 2)); if (at + 2 < bytes.length) dropped = true; break }
    const end = at + 2 + (bytes[at + 2] << 8 | bytes[at + 3])
    if (marker === undefined || marker < 0xc0 || marker === 0xff || !(end > at + 3) || end > bytes.length) return undefined
    const needed = NEEDED[marker]
    if (marker === 0xfe || marker >= 0xe0 && marker <= 0xef && !(needed && [...needed].every((c, i) => bytes[at + 4 + i] === c.charCodeAt(0)))) dropped = true
    else if (marker === 0xe0 && end > at + JFIF_LENGTH) {
      const head = bytes.slice(at, at + JFIF_LENGTH)
      head[2] = 0; head[3] = JFIF_LENGTH - 2; head[16] = head[17] = 0
      kept.push(head); dropped = true
    } else kept.push(bytes.subarray(at, end))
    at = end
    if (marker !== 0xda) continue
    // The data of a scan runs to the next marker that is neither an escaped byte nor a restart.
    let next = at
    while (next < bytes.length && !(bytes[next] === 0xff && next + 1 < bytes.length && bytes[next + 1] !== 0 && bytes[next + 1] !== 0xff && !(bytes[next + 1] >= 0xd0 && bytes[next + 1] <= 0xd7))) next++
    kept.push(bytes.subarray(at, next))
    at = next
  }
  if (!dropped) return undefined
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
