/**
 * An image written into the page content itself (`BI … ID … EI`) as an image object, so an
 * area over it is redacted like any other image. Short names are spelled out (ISO 32000, 8.9.7).
 */
import { PDFBool, PDFHexString, PDFName, PDFNumber, PDFRawStream, type PDFContext, type PDFDict, type PDFObject } from 'pdf-lib'
import { inlineImage, type ContentToken } from '../sourceText/contentTokens'
import { fallback } from './removePlan'
import { bytesOf } from './removeStreams'
import { msg } from '../../i18n'

const KEYS: Record<string, string> = { BPC: 'BitsPerComponent', CS: 'ColorSpace', D: 'Decode', DP: 'DecodeParms', F: 'Filter', H: 'Height', IM: 'ImageMask', I: 'Interpolate', W: 'Width' }
const SPACES: Record<string, string> = { G: 'DeviceGray', RGB: 'DeviceRGB', CMYK: 'DeviceCMYK', I: 'Indexed' }
const FILTERS: Record<string, string> = { AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', Fl: 'FlateDecode', RL: 'RunLengthDecode', CCF: 'CCITTFaxDecode', DCT: 'DCTDecode' }
const DEVICE = new Set(Object.values(SPACES))
const plainName = (raw: string) => raw.slice(1).replace(/#([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
const unreadable = () => fallback('inline-image', msg('redaction.image.embeddedImageLiesUnderArea'))

function objectOf(token: ContentToken, context: PDFContext, names: Record<string, string>): PDFObject {
  if (token.kind === 'name') { const name = plainName(token.raw); return PDFName.of(names[name] ?? name) }
  if (token.kind === 'number' && Number.isFinite(Number(token.raw))) return PDFNumber.of(Number(token.raw))
  if (token.kind === 'string' && token.bytes) return PDFHexString.of(Array.from(token.bytes, b => b.toString(16).padStart(2, '0')).join(''))
  if (token.raw === 'true' || token.raw === 'false') return token.raw === 'true' ? PDFBool.True : PDFBool.False
  if (token.kind === 'array') return context.obj((token.items ?? []).map(item => objectOf(item, context, names)))
  if (token.kind === 'dict') return dictOf(token.items ?? [], context, {}, () => names)
  return unreadable()
}
function dictOf(items: readonly ContentToken[], context: PDFContext, keys: Record<string, string>, namesOf: (key: string) => Record<string, string>): PDFDict {
  const dict = context.obj({})
  for (let k = 0; k < items.length; k += 2) {
    if (items[k].kind !== 'name' || !items[k + 1]) unreadable()
    const short = plainName(items[k].raw), key = keys[short] ?? short
    dict.set(PDFName.of(key), objectOf(items[k + 1], context, namesOf(key)))
  }
  return dict
}

/** `from`: just after `BI`; `space`: a colour space the page names. */
export function inlineObject(content: string, from: number, context: PDFContext, space: (name: string) => PDFObject | undefined): PDFRawStream {
  let image: ReturnType<typeof inlineImage>
  try { image = inlineImage(content, from) } catch { return unreadable() }
  const dict = dictOf(image.dict, context, KEYS, key => key === 'ColorSpace' ? SPACES : key === 'Filter' ? FILTERS : {})
  dict.delete(PDFName.of('L')); dict.delete(PDFName.of('Length'))
  dict.set(PDFName.of('Type'), PDFName.of('XObject')); dict.set(PDFName.of('Subtype'), PDFName.of('Image'))
  const own = dict.get(PDFName.of('ColorSpace'))
  if (own instanceof PDFName && !DEVICE.has(own.decodeText())) dict.set(PDFName.of('ColorSpace'), space(own.decodeText()) ?? unreadable())
  return PDFRawStream.of(dict, bytesOf(content.slice(image.data, image.dataEnd)))
}
