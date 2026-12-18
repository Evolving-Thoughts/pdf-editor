import { MessageError, msg } from '../../i18n'
import { inspectImage } from './imageFormat'

/** Local-only browser decoding, separate from UI and PDF libraries. */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024
export const MAX_IMAGE_PIXELS = 40_000_000
/** What a placed picture keeps at most (Gemini 9): iOS refuses canvases over 16.7 megapixels and counts every canvas until it is
 *  collected. 4096 on the long side still covers a whole A4 page at 300 dpi. */
export const PLACED_LONG_SIDE = 4096
export const PLACED_PIXELS = 16_000_000

/** The size a picture is kept at: never larger than it is, never more than a phone's canvas holds. */
export function placedSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, PLACED_LONG_SIDE / Math.max(width, height), Math.sqrt(PLACED_PIXELS / (width * height)))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}

export async function importImage(file: File): Promise<{ dataUrl: string; pixelWidth: number; pixelHeight: number; name: string }> {
  if (file.size > MAX_IMAGE_BYTES) throw new MessageError(msg('pages.imageTooLarge'))
  const bytes = new Uint8Array(await file.arrayBuffer())
  const dimensions = inspectImage(bytes)
  if (dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) throw new MessageError(msg('pages.imageTooManyPixels'))
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch { throw new MessageError(msg('pages.imageUnreadable')) }
  try {
    if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) throw new MessageError(msg('pages.imageTooManyPixels'))
    const { width, height } = placedSize(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    try {
      const context = canvas.getContext('2d')
      if (!context) throw new MessageError(msg('pages.imageNotLoaded'))
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, width, height)
      const dataUrl = canvas.toDataURL('image/png')
      if (!dataUrl.startsWith('data:image/png;base64,')) throw new MessageError(msg('pages.imageNotLoaded'))
      return { dataUrl, pixelWidth: width, pixelHeight: height, name: file.name }
    } finally {
      // iOS gives a canvas's memory back only once it is collected; a used one is emptied now.
      canvas.width = 0
      canvas.height = 0
    }
  } finally { bitmap.close() }
}
