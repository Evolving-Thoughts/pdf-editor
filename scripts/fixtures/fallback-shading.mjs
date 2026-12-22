// T26.4: a white full-page shading drawn first. It looks like a plain page, but the
// precise remover cuts only gradients of up to eight parts (more could be a drawing of their own), so
// every area on this page takes the image fallback (`pattern-or-shading`). Smokes of the image path use it.
import { PDFName, PDFOperator } from 'pdf-lib'

/** Call before anything else is drawn on `page`, so the shading lies underneath. */
export function whiteShadingFirst(doc, page) {
  const { width, height } = page.getSize(), shading = whiteShading(doc, width, height)
  page.node.Resources().set(PDFName.of('Shading'), doc.context.obj({ ShFallback: shading }))
  page.pushOperators(PDFOperator.of('q'), PDFOperator.of('sh', [PDFName.of('ShFallback')]), PDFOperator.of('Q'))
}

/** Nine parts of one colour each. */
const parts = (colour) => ({ FunctionType: 3, Domain: [0, 1], Functions: Array.from({ length: 9 }, () => ({ FunctionType: 2, Domain: [0, 1], C0: colour, C1: colour, N: 1 })), Bounds: [1, 2, 3, 4, 5, 6, 7, 8].map(n => n / 9), Encode: Array.from({ length: 18 }, (_, n) => n % 2) })

/** The shading object alone, for pages that write their own resources and content (draw it first with `/ShFallback sh`). */
export const whiteShading = (doc, width, height) =>
  doc.context.register(doc.context.obj({ ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, width, height], Extend: [true, true], Function: parts([1, 1, 1]) }))
