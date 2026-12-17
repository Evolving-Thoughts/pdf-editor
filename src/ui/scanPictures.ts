// The browser side of scanning (T39.10): the camera, pictures from files and from the video, and JPEG pages. The flow itself is
// ScanSession in the core; these are its ports. Nothing is stored: pictures live in memory until the dialog closes.
import { importImage, MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS } from '../core/images/importImage'
import { MessageError, msg } from '../i18n'
import { SCAN_JPEG_QUALITY, type ScanPage } from '../core/scan/scanPages'
import type { Rgba } from '../core/scan/raster'

/** Pictures are looked at and straightened at no more than this along the long side: more only costs time. */
const SHOT_LONG_SIDE = 3000

/** A picture to set straight: its pixels for the worker and a bitmap to show. */
export interface ScanShot { width: number; height: number; image: ImageData; bitmap: ImageBitmap }
/** A taken page: the JPEG for the PDF and a picture to show in the list. */
export interface TakenPage extends ScanPage { url: string }

export const cameraSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** The camera shown in a video element: the back camera where there is one (phones), else any; no sound. */
export class CameraFeed {
  private video: HTMLVideoElement | null = null
  private stream: MediaStream | null = null

  /** For a callback ref: the element the picture is shown in. */
  attach = (video: HTMLVideoElement | null) => {
    this.video = video
    if (video && this.stream) video.srcObject = this.stream
  }
  async open() {
    if (!cameraSupported()) throw new Error('unsupported')
    this.close()
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    })
    if (this.video) {
      this.video.srcObject = this.stream
      await this.video.play().catch(() => undefined)
    }
  }
  /** Stops every track, so the camera light goes out. */
  close() {
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
    if (this.video) this.video.srcObject = null
  }
  /** The current frame. */
  shot(): Promise<ScanShot> {
    const video = this.video
    if (!video?.videoWidth || !video.videoHeight) return Promise.reject(new MessageError(msg('pages.imageNotLoaded')))
    return shotFrom(video, video.videoWidth, video.videoHeight)
  }
}

function shotFrom(source: CanvasImageSource, width: number, height: number): Promise<ScanShot> {
  const scale = Math.min(1, SHOT_LONG_SIDE / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new MessageError(msg('pages.imageNotLoaded'))
  context.drawImage(source, 0, 0, w, h)
  const image = context.getImageData(0, 0, w, h)
  return createImageBitmap(canvas).then(bitmap => ({ width: w, height: h, image, bitmap }))
}

/** A photo or picture file, turned as its EXIF says; the same limits as for pictures placed on a page. */
export async function shotFromFile(file: File): Promise<ScanShot> {
  if (file.size > MAX_IMAGE_BYTES) throw new MessageError(msg('pages.imageTooLarge'))
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch {
    // Some browsers cannot decode every format directly; the picture import knows PNG and JPEG by their bytes.
    const imported = await importImage(file)
    const img = new Image()
    img.src = imported.dataUrl
    await img.decode()
    return shotFrom(img, imported.pixelWidth, imported.pixelHeight)
  }
  try {
    if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) throw new MessageError(msg('pages.imageTooManyPixels'))
    return await shotFrom(bitmap, bitmap.width, bitmap.height)
  } finally { bitmap.close() }
}

/** A straightened picture as a JPEG page. */
export async function takenPage(image: Rgba): Promise<TakenPage> {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d')
  if (!context) throw new MessageError(msg('pages.imageNotLoaded'))
  context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', SCAN_JPEG_QUALITY))
  if (!blob) throw new MessageError(msg('pages.compressJpegFailed'))
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: image.width, height: image.height, url: URL.createObjectURL(blob) }
}
