import { describe, expect, test, vi } from 'vitest'
import { degrees, PDFDocument, StandardFonts } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { imageSize, pageImagesOf, parsePageList, renderPageImages, type PageRasterizer } from '../../src/core/pageImages'
import { runExport, type ExportRequest } from '../../src/core/pdf/exportPipeline'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { inspectImage } from '../../src/core/images/imageFormat'
import type { Textbox } from '../../src/core/model'
import { msg } from '../../src/i18n'

/** A PNG header that names its size: enough for the count and size checks. */
const fakePng = (width: number, height: number) => {
  const bytes = new Uint8Array(33)
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82])
  new DataView(bytes.buffer).setUint32(16, width)
  new DataView(bytes.buffer).setUint32(20, height)
  return bytes
}

/** Reads the PDF it is given with PDF.js (sizes as shown, and the text it would draw). */
const texts: string[][] = []
const rasterize: PageRasterizer = async pdf => {
  const task = getDocument({ data: pdf.slice() }), doc = await task.promise
  const seen: string[] = []
  texts.push(seen)
  return {
    pageCount: doc.numPages,
    pageSize: async index => {
      const viewport = (await doc.getPage(index + 1)).getViewport({ scale: 1 })
      return { width: viewport.width, height: viewport.height }
    },
    render: async (index, scale) => {
      const page = await doc.getPage(index + 1), viewport = page.getViewport({ scale })
      seen.push((await page.getTextContent()).items.map(item => ('str' in item ? item.str : '')).join(' '))
      return fakePng(Math.round(viewport.width), Math.round(viewport.height))
    },
    close: () => task.destroy(),
  }
}
const names = { page: (number: number, extension: string) => `vertrag-Seite-${number}.${extension}`, zip: 'vertrag-Bilder.zip' }

async function source() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Kontonummer 1234 5678 geheim', { x: 60, y: 700, size: 14, font })
  doc.addPage([595, 842]).drawText('Seite zwei', { x: 60, y: 700, size: 14, font })
  const turned = doc.addPage([400, 600])
  turned.setRotation(degrees(90))
  return doc.save()
}
const box: Textbox = { id: 't', pageId: '', x: 60, y: 100, text: 'Zusatz-auf-der-Folie', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }

describe('T39.11: pages as pictures', () => {
  test('all pages: one picture per page in a ZIP, each as large as the page at the chosen resolution, turned pages as shown', async () => {
    const original = await source(), pages = await inspectPages(original, 'original')
    const exportPdf = async (request: ExportRequest) => (await runExport(request, () => { throw new Error('not used') })).original
    const file = await pageImagesOf({ original, state: { pages, overlays: [] } }, { pages: [], format: 'png', dpi: 150, foil: true }, { exportPdf, rasterize }, names)
    expect(file).toMatchObject({ name: 'vertrag-Bilder.zip', type: 'application/zip' })
    const entries = unzipSync(file.bytes)
    expect(Object.keys(entries)).toEqual(['vertrag-Seite-1.png', 'vertrag-Seite-2.png', 'vertrag-Seite-3.png'])
    expect(Object.values(entries).map(bytes => inspectImage(bytes))).toEqual([
      { width: 1240, height: 1754 }, { width: 1240, height: 1754 }, { width: 1250, height: 833 },
    ])
  })

  test('chosen pages: one page is one picture, no ZIP; JPG gets its own extension and type', async () => {
    const original = await source()
    const progress = vi.fn()
    const one = await renderPageImages(original, { pages: [1], format: 'jpeg', dpi: 72, foil: true }, rasterize, names, { onProgress: progress })
    expect(one).toMatchObject({ name: 'vertrag-Seite-2.jpg', type: 'image/jpeg' })
    expect(inspectImage(one.bytes)).toEqual({ width: 595, height: 842 })
    expect(progress).toHaveBeenLastCalledWith({ done: 1, total: 1 })
    const two = await renderPageImages(original, { pages: [2, 0], format: 'png', dpi: 300, foil: true }, rasterize, names)
    expect(Object.keys(unzipSync(two.bytes))).toEqual(['vertrag-Seite-3.png', 'vertrag-Seite-1.png'])
  })

  test('with or without the foil: the pictures come from the export PDF, with the added text or without it', async () => {
    const original = await source(), pages = await inspectPages(original, 'original')
    const state = { pages, overlays: [{ ...box, pageId: pages[0].id }] }
    const exportPdf = async (request: ExportRequest) => (await runExport(request, () => { throw new Error('not used') })).original
    texts.length = 0
    await pageImagesOf({ original, state }, { pages: [0], format: 'png', dpi: 72, foil: true }, { exportPdf, rasterize }, names)
    await pageImagesOf({ original, state }, { pages: [0], format: 'png', dpi: 72, foil: false }, { exportPdf, rasterize }, names)
    expect(texts[0][0]).toContain('Zusatz-auf-der-Folie')
    expect(texts[1][0]).not.toContain('Zusatz-auf-der-Folie')
    expect(texts[1][0]).toContain('Kontonummer')
  })

  test('pending redactions are never exported as a mere box over readable text: refused before any export or rendering', async () => {
    const original = await source(), pages = await inspectPages(original, 'original')
    const exportPdf = vi.fn(async () => original), raster = vi.fn(rasterize)
    const pending = { pages, overlays: [], redactions: [{ id: 'r', pageId: pages[0].id, x: 50, y: 120, width: 300, height: 30, fill: 'black' as const }] }
    for (const foil of [true, false])
      await expect(pageImagesOf({ original, state: pending }, { pages: [], format: 'png', dpi: 150, foil }, { exportPdf, rasterize: raster }, names))
        .rejects.toMatchObject({ msg: msg('export.redactionsPending') })
    expect(exportPdf).not.toHaveBeenCalled()
    expect(raster).not.toHaveBeenCalled()
  })

  test('sizes stay within what a browser canvas holds; page lists read like „1, 3-5“', () => {
    expect(imageSize({ width: 595, height: 842 }, 300)).toEqual({ scale: 300 / 72, width: 2479, height: 3508, reduced: false })
    const poster = imageSize({ width: 2384, height: 3370 }, 300)
    expect(poster.reduced).toBe(true)
    expect(poster.width * poster.height).toBeLessThanOrEqual(16_000_000)
    expect(parsePageList('1, 3-5', 6)).toEqual([0, 2, 3, 4])
    expect(parsePageList('4; 2 – 3, 2', 6)).toEqual([3, 1, 2])
    for (const bad of ['', '0', '7', '3-2', 'a', '1,,x']) expect(parsePageList(bad, 6)).toBeNull()
  })
})

describe('Codex review 11: pictures of many pages stay within what a phone can hold', () => {
  const big = (bytes: number): PageRasterizer => async () => ({
    pageCount: 5,
    pageSize: async () => ({ width: 595, height: 842 }),
    render: vi.fn(async () => new Uint8Array(bytes)),
    close: async () => {},
  })

  test('pictures that would be too large together are refused with a clear reason, before the ZIP is built', async () => {
    const raster = big(400), document = await raster(new Uint8Array())
    const rasterize = vi.fn(async () => document)
    await expect(renderPageImages(new Uint8Array(), { pages: [], format: 'png', dpi: 300, foil: true }, rasterize, names, { budget: 1000 }))
      .rejects.toMatchObject({ msg: msg('pages.imagesTooLarge') })
    // It stops at the page that goes over the budget, not after all of them.
    expect(vi.mocked(document.render).mock.calls.length).toBe(3)
  })

  test('within the budget every page is there: nothing is left out in silence', async () => {
    const file = await renderPageImages(new Uint8Array(), { pages: [], format: 'png', dpi: 300, foil: true }, big(100), names, { budget: 1000 })
    expect(Object.keys(unzipSync(file.bytes))).toHaveLength(5)
  })
})
