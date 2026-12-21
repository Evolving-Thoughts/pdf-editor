// T21.8 fixture: one typeface embedded as two subsets on two pages, as Word or
// LibreOffice write it (six-letter tag + same name). Page 1 has no „ß“; page 2
// does. `other` makes the second subset a different typeface under the same name.
// `forms` puts page 2's text into that many nested Form XObjects, its font only in
// the innermost one's resources; `cycle` makes the innermost form draw the outer one again.
import { PDFDocument, PDFName, PDFDict, PDFRef } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { readFileSync } from 'node:fs'

const SANS = 'node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'
const SERIF = 'node_modules/@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff'
export const FIRST_PAGE_TEXT = 'Die Ost-West-Strasse ist lang und breit.'
export const SECOND_PAGE_TEXT = 'Grüße aus der Hauptstraße'

export async function twoSubsetsPdf({ other = false, forms = 0, cycle = false } = {}) {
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
  if (forms) intoForms(saved, saved.getPages()[1], forms, cycle)
  return saved.save()
}
/** Move a page's content into `depth` nested Form XObjects; only the innermost keeps the page's resources. */
function intoForms(doc, page, depth, cycle) {
  const { context } = doc, node = page.node, { width, height } = page.getSize()
  const contents = node.get(PDFName.of('Contents'))
  const refs = contents instanceof PDFRef ? [contents] : contents.asArray()
  if (refs.length !== 1) throw new Error('one content stream expected')
  // The page's own content stream (with its filter) becomes the innermost form.
  const stream = context.lookup(refs[0])
  for (const [key, value] of Object.entries({ Type: 'XObject', Subtype: 'Form' })) stream.dict.set(PDFName.of(key), PDFName.of(value))
  stream.dict.set(PDFName.of('BBox'), context.obj([0, 0, width, height]))
  stream.dict.set(PDFName.of('Resources'), node.Resources())
  const form = (content, resources) => context.register(context.stream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, width, height], Resources: resources }))
  let inner = refs[0]
  for (let i = 1; i < depth; i++) inner = form(`q /Fx${i} Do Q`, context.obj({ XObject: { [`Fx${i}`]: inner } }))
  if (cycle) stream.dict.lookup(PDFName.of('Resources'), PDFDict).set(PDFName.of('XObject'), context.obj({ Loop: inner }))
  node.set(PDFName.of('Resources'), context.obj({ XObject: { Fx0: inner } }))
  node.set(PDFName.of('Contents'), context.register(context.stream('q /Fx0 Do Q')))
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
