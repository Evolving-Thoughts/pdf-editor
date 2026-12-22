// A PDF with layers and the way viewers show it: pdf.js paints a page, colours tell which layer is on.
import { resolve } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDict, PDFDocument, PDFName, PDFOperator, PDFString, rgb, type PDFObject, type PDFPage, type PDFRef } from 'pdf-lib'

export const key = PDFName.of
export const layer = (doc: PDFDocument, name: string, extra: Record<string, PDFObject | string> = {}): PDFRef =>
  doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of(name), ...extra }))

/** A square of 40 points in column `at`, drawn within the layer (or membership) `target`. */
export function square(page: PDFPage, at: number, target?: PDFObject) {
  page.node.normalize()
  const resources = page.node.Resources()!, name = `MC${at}`
  if (target) {
    const properties = resources.lookupMaybe(key('Properties'), PDFDict) ?? page.doc.context.obj({})
    resources.set(key('Properties'), properties)
    properties.set(key(name), target)
    page.pushOperators(PDFOperator.of('BDC' as never, [key('OC'), key(name)] as never))
  }
  page.drawRectangle({ x: 10 + at * 50, y: 100, width: 40, height: 40, color: rgb(1, 0, 0) })
  if (target) page.pushOperators(PDFOperator.of('EMC' as never))
}

/** The page's pixels as the viewer paints them (72 dpi). */
export async function paint(bytes: Uint8Array, index = 0) {
  const task = getDocument({ data: bytes.slice(), standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/', verbosity: 0 })
  const page = await (await task.promise).getPage(index + 1), viewport = page.getViewport({ scale: 1 })
  const canvas = createCanvas(viewport.width, viewport.height), context = canvas.getContext('2d')
  await page.render({ canvas: canvas as never, canvasContext: context as never, viewport }).promise
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  await task.destroy()
  return image
}
/** Which of the first `count` columns show their square. */
export async function shown(bytes: Uint8Array, index = 0, count = 3): Promise<boolean[]> {
  const { data, width, height } = await paint(bytes, index)
  return Array.from({ length: count }, (_, at) => { const p = ((height - 120) * width + 30 + at * 50) * 4; return data[p] === 255 && data[p + 1] === 0 })
}
