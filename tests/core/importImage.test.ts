import { afterEach, expect, test, vi } from 'vitest'
import { importImage, MAX_IMAGE_BYTES } from '../../src/core/images/importImage'
import { PNG_DATA_URL } from '../imageFixtures.js'
const png = () => new Uint8Array(Buffer.from(PNG_DATA_URL.split(',')[1], 'base64'))
afterEach(() => vi.unstubAllGlobals())
test('file limit is enforced before reading bytes or decoding', async () => {
  const read = vi.fn()
  await expect(importImage({ size: MAX_IMAGE_BYTES + 1, arrayBuffer: read } as unknown as File)).rejects.toThrow('50 MB')
  expect(read).not.toHaveBeenCalled()
})
test('oversized pixel dimensions are rejected before allocation/decoding', async () => {
  const bytes = png(); const view = new DataView(bytes.buffer)
  view.setUint32(16, 30_000); view.setUint32(20, 30_000)
  const decode = vi.fn(); vi.stubGlobal('createImageBitmap', decode)
  await expect(importImage(new File([bytes], 'huge.png'))).rejects.toThrow('40 Megapixel')
  expect(decode).not.toHaveBeenCalled()
})
test('decoder failures become an actionable error', async () => {
  vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('decoder')))
  await expect(importImage(new File([png()], 'broken.png'))).rejects.toThrow('beschädigt')
})
test('bitmap is closed even if a browser cannot provide a canvas context', async () => {
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 120, height: 60, close }))
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
  await expect(importImage(new File([png()], 'logo.png'))).rejects.toThrow('Gerät')
  expect(close).toHaveBeenCalledOnce()
})

/** A canvas that notes its sizes and what was drawn, as a browser without canvases in Node would. */
function fakeCanvas(dataUrl = 'data:image/png;base64,AAAA') {
  const canvas = {
    width: 0, height: 0, sizes: [] as [number, number][], drawn: [] as unknown[][],
    getContext: () => ({ drawImage: (...args: unknown[]) => { canvas.drawn.push(args); canvas.sizes.push([canvas.width, canvas.height]) } }),
    toDataURL: () => dataUrl,
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  return canvas
}

test('a big photo is scaled to what iOS can hold, keeping its shape, and the canvas is given back (Gemini 9)', async () => {
  const close = vi.fn(), bitmap = { width: 6000, height: 4500, close }
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
  const canvas = fakeCanvas()
  const image = await importImage(new File([png()], 'photo.png'))
  const [[width, height]] = canvas.sizes
  expect(width * height).toBeLessThanOrEqual(16_777_216)
  expect(Math.max(width, height)).toBeLessThanOrEqual(4096)
  // Enough for a whole A4 page at 300 dpi.
  expect(Math.max(width, height)).toBeGreaterThanOrEqual(3508)
  expect(canvas.drawn[0]).toEqual([bitmap, 0, 0, width, height])
  expect(image).toMatchObject({ pixelWidth: width, pixelHeight: height })
  expect(image.pixelWidth / image.pixelHeight).toBeCloseTo(6000 / 4500, 2)
  expect([canvas.width, canvas.height]).toEqual([0, 0])
  expect(close).toHaveBeenCalledOnce()
})

test('a small picture keeps every pixel', async () => {
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 1200, height: 800, close: vi.fn() }))
  const canvas = fakeCanvas()
  const image = await importImage(new File([png()], 'logo.png'))
  expect(canvas.sizes).toEqual([[1200, 800]])
  expect(image).toMatchObject({ pixelWidth: 1200, pixelHeight: 800 })
})

test('the canvas is given back also when the picture could not be made', async () => {
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 1200, height: 800, close: vi.fn() }))
  const canvas = fakeCanvas('data:,')
  await expect(importImage(new File([png()], 'logo.png'))).rejects.toThrow()
  expect([canvas.width, canvas.height]).toEqual([0, 0])
})
