// T21.8 fixture: one typeface embedded as two subsets on two pages, as Word or
// LibreOffice write it (six-letter tag + same name). Page 1 has no „ß“; page 2
// does. `other` makes the second subset a different typeface under the same name.
import { PDFDocument, PDFName } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { readFileSync } from 'node:fs'

const SANS = 'node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'
const SERIF = 'node_modules/@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff'
export const FIRST_PAGE_TEXT = 'Die Ost-West-Strasse ist lang und breit.'
export const SECOND_PAGE_TEXT = 'Grüße aus der Hauptstraße'

export async function twoSubsetsPdf({ other = false } = {}) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const a = await doc.embedFont(readFileSync(SANS), { subset: true })
  const b = await doc.embedFont(readFileSync(other ? SERIF : SANS), { subset: true })
  doc.addPage([595, 842]).drawText(FIRST_PAGE_TEXT, { font: a, size: 12, x: 60, y: 700 })
  doc.addPage([595, 842]).drawText(SECOND_PAGE_TEXT, { font: b, size: 12, x: 60, y: 700 })
  const saved = await PDFDocument.load(await doc.save())
  saved.getPages().forEach((page, i) => {
    const fonts = page.node.Resources().lookup(PDFName.of('Font'))
    for (const [, ref] of fonts.entries()) tagSubset(saved, saved.context.lookup(ref), `${i ? 'BBBBBB' : 'AAAAAA'}+NotoSans-Regular`)
  })
  return saved.save()
}
/** Give a pdf-lib font (and its descendant) the name a subsetting producer writes. */
export function tagSubset(doc, font, name) {
  font.set(PDFName.of('BaseFont'), PDFName.of(name))
  for (const ref of font.lookup(PDFName.of('DescendantFonts'))?.asArray() ?? []) {
    const cid = doc.context.lookup(ref)
    cid.set(PDFName.of('BaseFont'), PDFName.of(name))
    cid.lookup(PDFName.of('FontDescriptor'))?.set(PDFName.of('FontName'), PDFName.of(name))
  }
}
