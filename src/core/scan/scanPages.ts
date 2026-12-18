// From straightened pictures to PDF pages (T39.10): how large a page becomes, in pixels and in points, and the PDF itself with
// one JPEG per page. 200 dpi on A4 keeps text sharp for reading and recognition without making the file large.
import { PDFDocument } from 'pdf-lib'
import { distance, type Quad } from './geometry'

export const SCAN_DPI = 200
/** The short side of a scanned page: A4's 210 mm. */
export const SCAN_SHORT_SIDE_PT = 210 * 72 / 25.4
/** The long side of A4 at 200 dpi: no scan page gets more pixels than that along its long side. */
export const SCAN_LONG_SIDE_PX = Math.round(297 / 25.4 * SCAN_DPI)
const MIN_LONG_SIDE_PX = 800
/** Long side over short side of paper sizes a measured sheet snaps to: A series, US Letter. */
const PAPER_RATIOS = [Math.SQRT2, 11 / 8.5]
export const SCAN_JPEG_QUALITY = 0.8

/** A straightened page, ready to become a PDF page. */
export interface ScanPage { jpeg: Uint8Array; width: number; height: number }

/**
 * Pixel size of the straight page for corners in a picture: the measured proportions, snapped to A4 or Letter when close
 * (perspective makes the measure a little uncertain), at no more than 200 dpi on A4 and not more than the picture holds.
 */
export function straightSize(quad: Quad): { width: number; height: number } {
  const across = (distance(quad[0], quad[1]) + distance(quad[3], quad[2])) / 2
  const down = (distance(quad[0], quad[3]) + distance(quad[1], quad[2])) / 2
  if (across < 1 || down < 1) throw new Error('corners too close')
  const portrait = down >= across
  let ratio = Math.max(across, down) / Math.min(across, down)
  const near = PAPER_RATIOS.find(paper => Math.abs(ratio - paper) / paper < 0.07)
  if (near) ratio = near
  const long = Math.round(Math.max(MIN_LONG_SIDE_PX, Math.min(SCAN_LONG_SIDE_PX, Math.max(across, down) * 1.15)))
  const short = Math.max(1, Math.round(long / ratio))
  return portrait ? { width: short, height: long } : { width: long, height: short }
}

/** Pixels for a page of the given size in points at 200 dpi, held to 16 megapixels. */
export function pagePixels(size: { width: number; height: number }): { width: number; height: number } {
  let scale = SCAN_DPI / 72
  const pixels = size.width * size.height * scale * scale
  if (pixels > 16_000_000) scale *= Math.sqrt(16_000_000 / pixels)
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) }
}

/** The page in points for a scan picture: 210 mm on the short side, the long side in the picture's proportion. */
export function scanPageSize(width: number, height: number): { width: number; height: number } {
  const unit = SCAN_SHORT_SIDE_PT / Math.min(width, height)
  return { width: width * unit, height: height * unit }
}

/** One PDF with one page per picture, each filled by its JPEG. `size` overrides the page size (straightening a page). */
export async function scanPdfBytes(pages: readonly ScanPage[], size?: { width: number; height: number }): Promise<Uint8Array> {
  if (!pages.length) throw new Error('no pages')
  const doc = await PDFDocument.create()
  for (const scan of pages) {
    const image = await doc.embedJpg(scan.jpeg)
    const { width, height } = size ?? scanPageSize(scan.width, scan.height)
    doc.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height })
  }
  return doc.save()
}
