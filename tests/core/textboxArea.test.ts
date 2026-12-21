// The area a textbox locks (E3) follows the export's real layout for the standard fonts: never narrower than what the export
// draws, so a paragraph cannot grow under its letters.
import * as fc from 'fast-check'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { beforeAll, expect, test } from 'vitest'
import { areaOf } from '../../src/core/objectGeometry'
import { editAreas, paragraphLock } from '../../src/core/sourceText/paragraphLocks'
import type { EditorState, Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { PDFFont } from 'pdf-lib'

const box = (text: string, extra: Partial<Textbox> = {}): Textbox =>
  ({ id: 't', pageId: 'p', x: 100, y: 500, text, font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false, ...extra })
const VARIANTS = {
  helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
} as const
const fonts = new Map<string, PDFFont>()
beforeAll(async () => {
  const doc = await PDFDocument.create()
  for (const list of Object.values(VARIANTS)) for (const name of list) fonts.set(name, await doc.embedFont(name))
})
/** What the export draws: the line's glyphs one after another (pdf-lib writes no kerning into the text). */
const drawn = (line: string, b: Textbox) => {
  const font = fonts.get(VARIANTS[b.font as keyof typeof VARIANTS][(b.bold ? 1 : 0) + (b.italic ? 2 : 0)])!
  return [...line].reduce((sum, c) => sum + font.widthOfTextAtSize(c, b.fontSize), 0)
}

test('wide capitals: the area reaches as far as the export draws them', () => {
  const b = box('WWWWW')
  expect(areaOf(b)!.right - b.x).toBeGreaterThanOrEqual(drawn('WWWWW', b) - 1e-9)
})

test('a paragraph beside wide capitals is locked when the letters really reach it', () => {
  const page: DocumentPage = { id: 'p', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
  const state: EditorState = { overlays: [box('MMMMM WWWW')], pages: [page], pageSources: [] }
  // The letters end near x 182; a paragraph starting at 175 lies under them.
  const paragraph = { left: 175, right: 400, bottom: 496, top: 510 }
  expect(paragraphLock(editAreas(state, 'p'), paragraph)).not.toBeNull()
})

test('narrow letters lock no more than they cover, plus the slant of an italic', () => {
  const b = box('iiiiiiiiii')
  expect(areaOf(b)!.right - b.x).toBeCloseTo(drawn('iiiiiiiiii', b))
  const italic = box('iiiiiiiiii', { italic: true })
  expect(areaOf(italic)!.right - italic.x).toBeGreaterThan(drawn('iiiiiiiiii', italic))
})

test('property: for every standard font and style, the area holds each line as the export draws it', () => {
  const text = fc.array(fc.stringMatching(/^[ -~äöüÄÖÜß€]{0,30}$/), { minLength: 1, maxLength: 4 }).map(lines => lines.join('\n'))
  fc.assert(fc.property(text, fc.constantFrom('helvetica', 'times', 'courier'), fc.boolean(), fc.boolean(), fc.integer({ min: 4, max: 48 }),
    (value, font, bold, italic, fontSize) => {
      const b = box(value, { font, bold, italic, fontSize })
      const area = areaOf(b)
      if (!value.trim()) return area === null
      for (const line of value.split('\n')) expect(area!.right - b.x).toBeGreaterThanOrEqual(drawn(line, b) - 1e-9)
    }), { numRuns: 300 })
})
