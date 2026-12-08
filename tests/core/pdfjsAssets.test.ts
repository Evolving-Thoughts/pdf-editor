import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFJS_ASSETS } from '../../src/core/pdf/loadPdf'

// Without these PDF.js leaves JBIG2 and JPEG 2000 images (most scans) blank, e.g. the cover of 4-Chord-Song.pdf.
describe('PDF.js assets', () => {
  it('points PDF.js at the decoders, CMaps, standard fonts and ICC profiles the app serves itself', () => {
    expect(PDFJS_ASSETS).toMatchObject({
      wasmUrl: '/pdfjs/wasm/', cMapUrl: '/pdfjs/cmaps/', cMapPacked: true,
      standardFontDataUrl: '/pdfjs/standard_fonts/', iccUrl: '/pdfjs/iccs/',
    })
  })

  it('finds every file the copy script serves in the installed pdfjs-dist', () => {
    const dist = join(process.cwd(), 'node_modules/pdfjs-dist')
    for (const file of ['wasm/jbig2.wasm', 'wasm/jbig2_nowasm_fallback.js', 'wasm/openjpeg.wasm', 'wasm/openjpeg_nowasm_fallback.js', 'wasm/qcms_bg.wasm',
      'cmaps/UniJIS-UCS2-H.bcmap', 'standard_fonts/LiberationSans-Regular.ttf'])
      expect(existsSync(join(dist, file)), file).toBe(true)
  })
})
