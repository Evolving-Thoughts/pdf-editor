// A textbox in a bundled font covers what the export draws: never less, and hardly more.
import { readFileSync } from 'node:fs'
import * as fc from 'fast-check'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, type PDFFont } from 'pdf-lib'
import { beforeAll, expect, test } from 'vitest'
import { bundledLineWidth } from '../../src/core/bundledLineWidth'
import { BUNDLED_FONTS } from '../../src/core/fonts'
import type { Textbox } from '../../src/core/model'
import { embedOverlayFont } from '../../src/core/pdf/exportPdf'
import { serveFontFiles } from './fontFiles'
import { textLineWidth } from '../../src/core/objectGeometry'

serveFontFiles()
const fonts = new Map<string, PDFFont>()
const variant = (bold: boolean, italic: boolean) => `${bold ? 700 : 400}-${italic ? 'italic' : 'normal'}`
beforeAll(async () => {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  for (const family of BUNDLED_FONTS) for (const bold of [false, true]) for (const italic of [false, true]) {
    if (italic && family === 'caveat') continue
    const file = `${family}-latin-${variant(bold, italic)}.woff`
    fonts.set(`${family} ${variant(bold, italic)}`, await doc.embedFont(readFileSync(`node_modules/@fontsource/${family}/files/${file}`)))
  }
})
type Style = Pick<Textbox, 'font' | 'bold' | 'italic' | 'fontSize'>
const drawn = (line: string, { font, bold, italic, fontSize }: Style) => fonts.get(`${font} ${variant(bold, italic && font !== 'caveat')}`)!.widthOfTextAtSize(line, fontSize)

test('property: for every bundled font and style, a line reaches at least as far as the export draws it', () => {
  fc.assert(fc.property(fc.stringMatching(/^[ -~äöüÄÖÜßéèñ§–„“€]{1,40}$/), fc.constantFrom(...BUNDLED_FONTS), fc.boolean(), fc.boolean(), fc.integer({ min: 4, max: 48 }), (line, font, bold, italic, fontSize) => {
    const style: Style = { font, bold, italic, fontSize }
    expect(textLineWidth(line, style)).toBeGreaterThanOrEqual(drawn(line, style) - 1e-6)
  }), { numRuns: 6000 })
})

test('narrow letters no longer cover half as much again', () => {
  for (const font of BUNDLED_FONTS) {
    const style: Style = { font, bold: false, italic: false, fontSize: 12 }, line = 'Die Miete ist fällig, bitte still.'
    expect(textLineWidth(line, style) / drawn(line, style)).toBeLessThan(1.04)
  }
})

test('letters from a further file or the stand-in font are as wide as the export draws them', async () => {
  const doc = await PDFDocument.create(), known = new Map<string, PDFFont>()
  for (const font of ['helvetica', 'times', ...BUNDLED_FONTS] as const) for (const bold of [false, true]) for (const text of ['ŒUVRE', 'ĐĐĐ ŴŴŴ', '™', 'Œil', 'ŽĚŇ ĲŊ', 'Łódź Ÿ']) {
    const box: Textbox = { id: 't', pageId: 'p', x: 0, y: 0, text, font, bold, italic: false, underline: false, fontSize: 100 }
    const embedded = await embedOverlayFont(doc, box, known)
    expect(textLineWidth(text, box), `${font} ${bold} ${text}`).toBeGreaterThanOrEqual(embedded.widthOfTextAtSize(text, 100) - 1e-6)
  }
})

test('other fonts are not answered here', () => {
  expect(bundledLineWidth('A', { font: 'helvetica', bold: false, italic: false, fontSize: 10 }, () => 7)).toBeNull()
})
