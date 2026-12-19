import { expect, test } from 'vitest'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts, decodePDFRawStream, type PDFPage } from 'pdf-lib'
import { composePages, inspectPages } from '../../src/core/pdf/pageOperations'

const KEEP = 'BILD-SEITE-EINS', SECRET = 'BILD-SEITE-ZWEI'

/** An image XObject whose pixel bytes are the marker text (a gray strip, one byte per pixel). */
function image(doc: PDFDocument, marker: string) {
  const bytes = new TextEncoder().encode(marker)
  return doc.context.register(doc.context.stream(bytes, { Type: 'XObject', Subtype: 'Image', Width: bytes.length, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
}
function content(doc: PDFDocument, page: PDFPage, text: string) {
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(text)))
}
/** Whether a marker is anywhere in a stream of the file. */
function carries(output: PDFDocument, marker: string) {
  return output.context.enumerateIndirectObjects().some(([, object]) => {
    if (!(object instanceof PDFRawStream)) return false
    try { return Buffer.from(decodePDFRawStream(object).decode()).toString('latin1').includes(marker) } catch { return false }
  })
}
/** Two scanned pages sharing one resource dictionary: page 1 draws Im1, page 2 draws Im2 (Codex review 3, finding 1). */
async function scanned(share: 'direct' | 'inherited') {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  const resources = doc.context.obj({ XObject: { Im1: image(doc, KEEP), Im2: image(doc, SECRET) } })
  if (share === 'direct') {
    const ref = doc.context.register(resources)
    for (const page of pages) page.node.set(PDFName.of('Resources'), ref)
  } else {
    for (const page of pages) page.node.delete(PDFName.of('Resources'))
    doc.catalog.Pages().set(PDFName.of('Resources'), resources)
  }
  content(doc, pages[0], 'q 200 0 0 200 0 0 cm /Im1 Do Q')
  content(doc, pages[1], 'q 200 0 0 200 0 0 cm /Im2 Do Q')
  return doc.save()
}

for (const share of ['direct', 'inherited'] as const)
  test(`extracting one of two pages that share a resource dictionary (${share}) leaves the other page's image behind`, async () => {
    const bytes = await scanned(share), pages = await inspectPages(bytes, 'scan')
    const output = await PDFDocument.load(await composePages(bytes, [], [pages[0]]))
    expect(carries(output, SECRET)).toBe(false)
    expect(carries(output, KEEP)).toBe(true)
    const xobjects = output.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
    expect(xobjects.keys().map(key => key.decodeText())).toEqual(['Im1'])
  })

test('deleting a page of a shared dictionary keeps every image the other page draws, and its fonts', async () => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  const resources = doc.context.register(doc.context.obj({ Font: { F1: font.ref }, XObject: { Im1: image(doc, KEEP), Im2: image(doc, SECRET) } }))
  for (const page of pages) page.node.set(PDFName.of('Resources'), resources)
  content(doc, pages[0], 'q 200 0 0 200 0 0 cm /Im2 Do Q')
  content(doc, pages[1], 'BT /F1 12 Tf 20 20 Td (Hallo) Tj ET q 10 0 0 10 0 0 cm /Im1 Do Q')
  const bytes = await doc.save(), all = await inspectPages(bytes, 'scan')
  const output = await PDFDocument.load(await composePages(bytes, [], [all[1]]))
  expect(carries(output, SECRET)).toBe(false)
  expect(carries(output, KEEP)).toBe(true)
  const kept = output.getPage(0).node.Resources()!
  expect(kept.lookup(PDFName.of('Font'), PDFDict).keys().map(key => key.decodeText())).toEqual(['F1'])
  expect(kept.lookup(PDFName.of('XObject'), PDFDict).keys().map(key => key.decodeText())).toEqual(['Im1'])
})

test('a form XObject on the kept page is thinned to what its own content draws, nested forms too', async () => {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  const shared = doc.context.register(doc.context.obj({ XObject: { Im1: image(doc, KEEP), Im2: image(doc, SECRET) } }))
  const inner = doc.context.register(doc.context.flateStream('/Im1 Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: shared }))
  const outer = doc.context.register(doc.context.flateStream('/Inner Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: { Inner: inner, Im2: shared } } }))
  pages[0].node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Fm1: outer } }))
  content(doc, pages[0], 'q 200 0 0 200 0 0 cm /Fm1 Do Q')
  pages[1].node.set(PDFName.of('Resources'), shared)
  content(doc, pages[1], '/Im2 Do')
  const bytes = await doc.save(), all = await inspectPages(bytes, 'scan')
  const output = await PDFDocument.load(await composePages(bytes, [], [all[0]]))
  expect(carries(output, SECRET)).toBe(false)
  expect(carries(output, KEEP)).toBe(true)
})

test('an appearance stream of a kept annotation that names the shared dictionary is thinned as well', async () => {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  const shared = doc.context.register(doc.context.obj({ XObject: { Im1: image(doc, KEEP), Im2: image(doc, SECRET) } }))
  for (const page of pages) page.node.set(PDFName.of('Resources'), shared)
  content(doc, pages[0], '/Im1 Do')
  content(doc, pages[1], '/Im2 Do')
  const appearance = doc.context.register(doc.context.flateStream('/Im1 Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: shared }))
  pages[0].node.set(PDFName.of('Annots'), doc.context.obj([doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [0, 0, 10, 10], AP: { N: appearance } })]))
  const bytes = await doc.save(), all = await inspectPages(bytes, 'scan')
  const output = await PDFDocument.load(await composePages(bytes, [], [all[0]]))
  expect(carries(output, SECRET)).toBe(false)
  expect(output.getPage(0).node.Annots()!.size()).toBe(1)
})

test('content the app cannot read refuses when its dictionary holds what only a left-out page uses', async () => {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  const shared = doc.context.register(doc.context.obj({ XObject: { Im1: image(doc, KEEP), Im2: image(doc, SECRET) } }))
  for (const page of pages) page.node.set(PDFName.of('Resources'), shared)
  content(doc, pages[0], '/Im1 Do 1 2 unbekannt')
  content(doc, pages[1], '/Im2 Do')
  const bytes = await doc.save(), all = await inspectPages(bytes, 'scan')
  await expect(composePages(bytes, [], [all[0]])).rejects.toThrow()
})

test('content the app cannot read is kept whole when nothing of a left-out page hangs on it', async () => {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  pages[0].node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Im1: image(doc, KEEP) } }))
  pages[1].node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Im2: image(doc, SECRET) } }))
  content(doc, pages[0], '/Im1 Do 1 2 unbekannt')
  content(doc, pages[1], '/Im2 Do')
  const bytes = await doc.save(), all = await inspectPages(bytes, 'scan')
  const output = await PDFDocument.load(await composePages(bytes, [], [all[0]]))
  expect(carries(output, KEEP)).toBe(true)
  expect(carries(output, SECRET)).toBe(false)
})

test('a Type3 font without its own resources keeps what its glyphs draw from the page', async () => {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  const glyph = doc.context.register(doc.context.flateStream('0 0 d0 /Im1 Do'))
  const type3 = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0],
    CharProcs: { a: glyph }, Encoding: { Type: 'Encoding', Differences: [97, 'a'] }, FirstChar: 97, LastChar: 97, Widths: [1] }))
  const shared = doc.context.register(doc.context.obj({ Font: { T3: type3 }, XObject: { Im1: image(doc, KEEP), Im2: image(doc, SECRET) } }))
  for (const page of pages) page.node.set(PDFName.of('Resources'), shared)
  content(doc, pages[0], 'BT /T3 10 Tf (a) Tj ET')
  content(doc, pages[1], '/Im2 Do')
  const bytes = await doc.save(), all = await inspectPages(bytes, 'scan')
  const output = await PDFDocument.load(await composePages(bytes, [], [all[0]]))
  expect(carries(output, KEEP)).toBe(true)
  expect(carries(output, SECRET)).toBe(false)
})

test('form fields of the kept page keep their appearance and fonts, even when the form shares the pages\' dictionary', async () => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [doc.addPage([300, 300]), doc.addPage([300, 300])]
  const form = doc.getForm()
  form.createTextField('kunde').addToPage(pages[0], { x: 20, y: 20, width: 200, height: 20 })
  form.getTextField('kunde').setText('Erika')
  form.createTextField('geheim').addToPage(pages[1], { x: 20, y: 20, width: 200, height: 20 })
  form.updateFieldAppearances(font)
  const shared = doc.context.register(doc.context.obj({ Font: { Helv: font.ref }, XObject: { Im1: image(doc, KEEP), Im2: image(doc, SECRET) } }))
  for (const page of pages) page.node.set(PDFName.of('Resources'), shared)
  form.acroForm.dict.set(PDFName.of('DR'), shared)
  form.acroForm.dict.set(PDFName.of('DA'), PDFString.of('/Helv 0 Tf 0 g'))
  content(doc, pages[0], '/Im1 Do')
  content(doc, pages[1], '/Im2 Do')
  const bytes = await doc.save({ updateFieldAppearances: false }), all = await inspectPages(bytes, 'form')
  const output = await PDFDocument.load(await composePages(bytes, [], [all[0]]))
  expect(carries(output, SECRET)).toBe(false)
  expect(carries(output, KEEP)).toBe(true)
  const fields = output.getForm().getFields()
  expect(fields.map(field => field.getName())).toEqual(['kunde'])
  expect(output.getForm().getTextField('kunde').getText()).toBe('Erika')
  const widget = output.getForm().getTextField('kunde').acroField.getWidgets()[0]
  expect(output.context.lookup(widget.getNormalAppearance() as never)).toBeInstanceOf(PDFRawStream)
  expect(carries(output, Buffer.from('Erika').toString('hex').toUpperCase())).toBe(true)
})
