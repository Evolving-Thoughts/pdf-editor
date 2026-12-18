// The browser side of scanning (T39.10): the camera, pictures from files and from the video, and JPEG pages. The flow itself is
// ScanSession in the core; these are its ports. Nothing is stored: pictures live in memory until the dialog closes.
import { MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS } from '../core/images/importImage'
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

/** The camera shown in a video element: the back camera where there is one (phones), else any; no sound. It tells when its
 *  picture stops on its own (track ended: screen lock, permission taken back, another app) and when it pauses (muted). */
export class CameraFeed {
  private video: HTMLVideoElement | null = null
  private stream: MediaStream | null = null
  private unwatch: (() => void) | null = null
  private onLost: () => void = () => undefined
  private onLive: (live: boolean) => void = () => undefined

  /** `lost`: the camera stopped by itself, the flow says so and offers it again (Codex 8). `live`: whether frames arrive,
   *  false while the track is muted, so „Aufnehmen“ cannot take a frozen picture. */
  listen(lost: () => void, live: (live: boolean) => void) {
    this.onLost = lost
    this.onLive = live
    return () => { this.onLost = () => undefined; this.onLive = () => undefined }
  }

  /** For a callback ref: the element the picture is shown in. */
  attach = (video: HTMLVideoElement | null) => {
    this.video = video
    if (video && this.stream) { video.srcObject = this.stream; this.play() }
  }
  async open() {
    if (!cameraSupported()) throw new Error('unsupported')
    this.close()
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    })
    this.stream = stream
    this.watch(stream)
    if (this.video) {
      this.video.srcObject = stream
      await this.play()
    }
  }
  private watch(stream: MediaStream) {
    const tracks = stream.getVideoTracks()
    const ended = () => { if (this.stream === stream) this.onLost() }
    const muted = () => { if (this.stream === stream) this.onLive(false) }
    const unmuted = () => { if (this.stream === stream) this.onLive(!!this.video?.videoWidth) }
    for (const track of tracks) {
      track.addEventListener('ended', ended)
      track.addEventListener('mute', muted)
      track.addEventListener('unmute', unmuted)
    }
    this.unwatch = () => {
      for (const track of tracks) {
        track.removeEventListener('ended', ended)
        track.removeEventListener('mute', muted)
        track.removeEventListener('unmute', unmuted)
      }
    }
  }
  /** Plays the picture (again): iOS pauses a video while it is not shown or the page was in the background. */
  play() { return this.video?.play().catch(() => undefined) ?? Promise.resolve() }
  /** Back in the foreground: a track that ended meanwhile counts as lost; otherwise the picture plays again. */
  recheck() {
    if (!this.stream) return
    if (this.stream.getVideoTracks().every(track => track.readyState === 'ended')) { this.onLost(); return }
    void this.play()
  }
  /** Stops every track, so the camera light goes out. */
  close() {
    this.unwatch?.()
    this.unwatch = null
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
  return createImageBitmap(canvas).then(bitmap => ({ width: w, height: h, image, bitmap })).finally(() => freeCanvas(canvas))
}

/** iOS counts the memory of every canvas until it is collected and refuses new ones past its limit: a used one gives it back. */
function freeCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}

/** A photo or picture file, turned as its EXIF says; the same limits as for pictures placed on a page. */
export async function shotFromFile(file: File): Promise<ScanShot> {
  if (file.size > MAX_IMAGE_BYTES) throw new MessageError(msg('pages.imageTooLarge'))
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch {
    // Some browsers cannot decode every format this way: the picture element decodes it, turned as its EXIF says, and is drawn
    // straight into the smaller shot. No canvas the size of the photo: iOS refuses canvases over 16.7 megapixels (Gemini 10).
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      try { await img.decode() } catch { throw new MessageError(msg('pages.imageUnreadable')) }
      if (!img.naturalWidth || !img.naturalHeight) throw new MessageError(msg('pages.imageUnreadable'))
      if (img.naturalWidth * img.naturalHeight > MAX_IMAGE_PIXELS) throw new MessageError(msg('pages.imageTooManyPixels'))
      return await shotFrom(img, img.naturalWidth, img.naturalHeight)
    } finally { URL.revokeObjectURL(url) }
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
  freeCanvas(canvas)
  if (!blob) throw new MessageError(msg('pages.compressJpegFailed'))
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: image.width, height: image.height, url: URL.createObjectURL(blob) }
}
