// The redaction env of the app: worker steps in the export worker, page text and
// page images from pdf.js on the composed file (same calls as for the open document).
import { composeRedactionInWorker, finishRedactionInWorker, type JobOptions } from './exportJob'
import { loadPdf, type RasterizedPage } from './loadPdf'
import { textOf } from '../textCache'
import type { RedactionEnv } from './redactDocument'
import { MessageError, msg } from '../../i18n'

/** Pixels per point of a page image in the redaction (300 dpi), as `rasterizePage` draws it. */
export const RASTER_SCALE = 300 / 72

/**
 * Whether this browser really draws into a canvas of this size. iOS Safari has none over 16.7 MP; depending on the
 * version it hands out no context or one that stays blank (Gemini review 10). Probed by drawing the far corner.
 */
export function canvasHolds(width: number, height: number, create: () => HTMLCanvasElement = () => document.createElement('canvas')): boolean {
  const canvas = create()
  try {
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return false
    context.fillRect(width - 1, height - 1, 1, 1)
    return context.getImageData(width - 1, height - 1, 1, 1).data[3] !== 0
  } catch {
    return false
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/** A page image only where the canvas holds it: otherwise the redaction stops with its reason instead of painting a blank page. */
export async function guardedRaster(size: { width: number; height: number }, render: () => Promise<RasterizedPage>, create?: () => HTMLCanvasElement): Promise<RasterizedPage> {
  if (!canvasHolds(Math.ceil(size.width * RASTER_SCALE), Math.ceil(size.height * RASTER_SCALE), create)) throw new MessageError(msg('pages.rasterTooLarge'))
  return render()
}

export const browserRedactionEnv = (options: Pick<JobOptions, 'signal'> = {}): RedactionEnv => ({
  compose: snapshot => composeRedactionInWorker(snapshot, options),
  finish: input => finishRedactionInWorker(input, options),
  async open(bytes) {
    const handle = await loadPdf('redaction', bytes)
    return {
      // eslint-disable-next-line no-restricted-syntax -- the check's second measure of the finished file: not the page text the cache holds
      text: (index, asMeasured) => asMeasured ? handle.getSearchText(index + 1, true) : textOf(handle).text(index).then(text => text.fragments),
      size: index => handle.getPageSize(index + 1),
      rasterize: async (index, marks) => guardedRaster(await handle.getPageSize(index + 1), () => handle.rasterizePage(index + 1, marks)),
      suggest: (index, marks) => handle.suggestReplacements(index + 1, marks),
      destroy: () => handle.destroy(),
    }
  },
})
