// Gemini review 10: iOS Safari has no canvas over 16.7 MP; the redaction's page image must be refused there, never left blank.
import { expect, test } from 'vitest'
import { canvasHolds, guardedRaster, RASTER_SCALE } from '../../src/core/pdf/redactionEnv'
import { msg } from '../../src/i18n'

/** A canvas as a browser hands it out: `limit` is the largest area it really draws. */
const browser = (limit: number, context = true) => () => {
  const canvas = { width: 0, height: 0, getContext: () => context ? {
    fillRect: () => {},
    getImageData: (x: number, y: number) => ({ data: [0, 0, 0, canvas.width * canvas.height <= limit && x < canvas.width && y < canvas.height ? 255 : 0] }),
  } : null }
  return canvas as unknown as HTMLCanvasElement
}

test('a canvas the browser cannot draw is found before the page is rendered into it', () => {
  expect(canvasHolds(4000, 4000, browser(16_777_216))).toBe(true)
  expect(canvasHolds(4961, 3508, browser(16_777_216))).toBe(false)
  expect(canvasHolds(4961, 3508, browser(40_000_000))).toBe(true)
  expect(canvasHolds(100, 100, browser(40_000_000, false))).toBe(false)
})

test('the page image of the redaction is refused where the canvas would stay blank (A3 at 300 dpi on an iPhone)', async () => {
  const a3 = { width: 842, height: 1191 }
  let drawn = 0
  const render = async () => { drawn++; return { png: new Uint8Array([1]), replacements: [] } }
  await expect(guardedRaster(a3, render, browser(16_777_216))).rejects.toMatchObject({ msg: msg('pages.rasterTooLarge') })
  expect(drawn).toBe(0)
  await expect(guardedRaster(a3, render, browser(40_000_000))).resolves.toMatchObject({ png: new Uint8Array([1]) })
  expect(RASTER_SCALE).toBe(300 / 72)
})
