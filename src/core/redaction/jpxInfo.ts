/** What the headers of a JPEG 2000 image say (ISO 15444-1), as far as its samples can be written plainly; no decoding here. */
export interface JpxInfo {
  width: number
  height: number
  /** Samples per pixel, all of them colours. */
  colours: number
  /** The colours by the image's own word: a device space, or an ICC profile. Missing where it does not say, or in another way. */
  space?: 'DeviceGray' | 'DeviceRGB' | Uint8Array
}

const SIGNATURE = [0, 0, 0, 12, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a]
/** The boxes that say no more than the samples and their colours. Others (colour table, opacity, own bit depths) change what is seen. */
const PLAIN_HEADERS = new Set(['ihdr', 'colr', 'res '])

/** The size header of the data itself; undefined unless every colour has eight bits, no sign and the full size. */
function codestream(bytes: Uint8Array): JpxInfo | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 42 || view.getUint32(0) !== 0xff4fff51) return undefined
  const [right, bottom, left, top] = [8, 12, 16, 20].map(at => view.getUint32(at)), colours = view.getUint16(40)
  if (![1, 3, 4].includes(colours) || bytes.length < 42 + colours * 3 || right <= left || bottom <= top) return undefined
  for (let n = 0; n < colours; n++) if (bytes[42 + n * 3] !== 7 || bytes[43 + n * 3] !== 1 || bytes[44 + n * 3] !== 1) return undefined
  return { width: right - left, height: bottom - top, colours }
}

interface Part { type: string; data: Uint8Array }
/** The boxes of a JP2 file one after the other; undefined where they do not fill it. */
function boxes(bytes: Uint8Array): Part[] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), parts: Part[] = []
  for (let at = 0; at < bytes.length;) {
    if (at + 8 > bytes.length) return undefined
    const stated = view.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    let head = 8, length = stated === 0 ? bytes.length - at : stated
    if (stated === 1) {
      if (at + 16 > bytes.length) return undefined
      head = 16
      length = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12)
    }
    if (length < head || at + length > bytes.length) return undefined
    parts.push({ type, data: bytes.subarray(at + head, at + length) })
    at += length
  }
  return parts
}

/** The first colour statement; readers take that one. */
function space(colr: Uint8Array, colours: number): JpxInfo['space'] | null {
  const view = new DataView(colr.buffer, colr.byteOffset, colr.byteLength)
  if (colr[0] === 1 && colr.length >= 7) {
    const named = view.getUint32(3)
    // 18 is YCC, which some readers turn into RGB and some do not.
    return named === 16 && colours === 3 ? 'DeviceRGB' : named === 17 && colours === 1 ? 'DeviceGray' : null
  }
  if (colr[0] === 2 && colr.length > 3 + 128) {
    const profile = colr.subarray(3), model = String.fromCharCode(...profile.subarray(16, 20))
    return view.getUint32(3) === profile.length && (model === 'RGB ' && colours === 3 || model === 'GRAY' && colours === 1) ? profile : null
  }
  return null
}

export function jpxInfo(bytes: Uint8Array): JpxInfo | undefined {
  if (!SIGNATURE.every((byte, n) => bytes[n] === byte)) return codestream(bytes)
  const file = boxes(bytes), headers = file?.filter(part => part.type === 'jp2h'), data = file?.filter(part => part.type === 'jp2c')
  if (headers?.length !== 1 || data?.length !== 1) return undefined
  const header = boxes(headers[0].data), info = codestream(data[0].data), colr = header?.find(part => part.type === 'colr')
  if (!header || !info || !header.every(part => PLAIN_HEADERS.has(part.type))) return undefined
  if (!colr) return info
  const own = space(colr.data, info.colours)
  return own ? { ...info, space: own } : undefined
}
