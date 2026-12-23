// T26.4 test environment: the redaction env of the app in Node. The worker steps run
// directly; pdf.js (legacy build) reads text and paints page images like rasterizePage,
// with the same mask rounding (maskPixels) and the same text geometry (searchFragments).
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { AnnotationMode, getDocument, normalizeUnicode, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import type { PageViewport } from 'pdfjs-dist'
import { composeRedaction, finishRedaction } from '../../src/core/pdf/redactionPipeline'
import type { RedactionEnv, RedactionView } from '../../src/core/pdf/redactDocument'
import { placesOnPage } from '../../src/core/pdf/glyphPlaces'
import { replacementsFor, searchFragments } from '../../src/core/pdf/pageText'
import { maskRects } from '../../src/core/pdf/rasterMask'
import { placeDecoders } from '../../src/core/redaction/readableImages'

const WASM = resolve('node_modules/pdfjs-dist/wasm')
placeDecoders({ wasmUrl: `${WASM}/`, read: async name => new Uint8Array(await readFile(resolve(WASM, name))) })

// One bundled font for every OS: a generic family without a matching system font (Linux CI)
// measures nothing, and the geometry silently falls back to equal character widths.
const MEASURE_FAMILY = 'Liberation Sans'
GlobalFonts.registerFromPath(resolve('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'), MEASURE_FAMILY)
const measureContext = createCanvas(8, 8).getContext('2d')
export const measure = (font: string, text: string) => { measureContext.font = font.replace(/px .*/, `px "${MEASURE_FAMILY}"`); return measureContext.measureText(text).width }

export async function openView(bytes: Uint8Array, dpi = 100): Promise<RedactionView> {
  const task = getDocument({ data: bytes.slice(), standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/', wasmUrl: `${WASM}/`, verbosity: 0 })
  const doc = await task.promise
  return {
    async text(index, asMeasured = false) {
      const page = await doc.getPage(index + 1)
      // As the app reads it (loadPdf.getSearchText): pdf.js's text, plus the drawn glyphs for ligatures (Codex r4 3, r5 1).
      // And the glyphs as drawn, for where each character starts.
      const content = await page.getTextContent() as TextContent
      return searchFragments(content, page.getViewport({ scale: 1 }) as unknown as PageViewport, measure,
        { content: await page.getTextContent({ disableNormalization: true }) as TextContent, normalize: normalizeUnicode, places: asMeasured ? undefined : await placesOnPage(page, content, OPS, normalizeUnicode, AnnotationMode.DISABLE) })
    },
    async size(index) { const v = (await doc.getPage(index + 1)).getViewport({ scale: 1 }); return { width: v.width, height: v.height } },
    async rasterize(index, marks) {
      const page = await doc.getPage(index + 1), view = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: dpi / 72 })
      const width = Math.ceil(viewport.width), height = Math.ceil(viewport.height), canvas = createCanvas(width, height), context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height)
      await page.render({ canvas: canvas as never, canvasContext: context as never, viewport }).promise
      context.setTransform(1, 0, 0, 1, 0, 0)
      for (const px of maskRects(marks, view, { width, height })) { context.fillStyle = px.fill === 'white' ? '#ffffff' : '#000000'; context.fillRect(px.left, px.top, px.width, px.height) }
      const replacements = marks.some(m => m.fill === 'white') ? replacementsFor(await page.getTextContent() as TextContent, view as unknown as PageViewport, page.userUnit, marks) : []
      return { png: new Uint8Array(canvas.toBuffer('image/png')), replacements }
    },
    async suggest(index, marks) { const page = await doc.getPage(index + 1); return replacementsFor(await page.getTextContent() as TextContent, page.getViewport({ scale: 1 }) as unknown as PageViewport, page.userUnit, marks) },
    destroy: () => task.destroy(),
  }
}

export const nodeEnv = (dpi = 100, overrides: Partial<RedactionEnv> = {}): RedactionEnv => ({
  compose: composeRedaction,
  finish: finishRedaction,
  open: bytes => openView(bytes, dpi),
  ...overrides,
})
