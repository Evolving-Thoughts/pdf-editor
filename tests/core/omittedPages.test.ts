import { expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFPageLeaf, PDFRawStream, PDFString, StandardFonts, decodePDFRawStream, type PDFPage } from 'pdf-lib'
import { composePages, exportPageDocument, inspectPages } from '../../src/core/pdf/pageOperations'

const SECRET = 'GEHEIM-SEITE-ZWEI'
const hex = (text: string) => Buffer.from(text).toString('hex')

/** Three pages; page 2 holds the secret. Page 1 links to page 2 by a direct destination and by a go-to action, and to page 3;
 *  all pages share one font. */
async function linkedDocument(extra?: (doc: PDFDocument, pages: PDFPage[]) => void) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3].map(() => doc.addPage([300, 300]))
  pages.forEach((page, index) => page.drawText(index === 1 ? SECRET : `Seite ${index + 1}`, { x: 20, y: 200, font, size: 12 }))
  const link = (rect: number[], target: Record<string, unknown>) => doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: rect, ...target }))
  const direct = link([10, 10, 50, 30], { Dest: [pages[1].ref, 'Fit'] })
  const action = link([60, 10, 100, 30], { A: { S: 'GoTo', D: [pages[1].ref, 'XYZ', 0, 300, 0] } })
  const chained = link([110, 10, 150, 30], { A: { S: 'URI', URI: PDFString.of('https://example.org'), Next: [{ S: 'GoTo', D: [pages[1].ref, 'Fit'] }] } })
  const kept = link([160, 10, 200, 30], { Dest: [pages[2].ref, 'Fit'] })
  pages[0].node.set(PDFName.of('Annots'), doc.context.obj([direct, action, chained, kept]))
  extra?.(doc, pages)
  return doc.save()
}

/** Every page dictionary in the file and whether the secret's text is anywhere in a stream. */
function inspect(output: PDFDocument) {
  const objects = output.context.enumerateIndirectObjects().map(([, object]) => object)
  const pageDicts = objects.filter(object => object instanceof PDFDict && object.get(PDFName.of('Type'))?.toString() === '/Page')
  const text = objects.filter((object): object is PDFRawStream => object instanceof PDFRawStream)
    .map(stream => { try { return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1') } catch { return '' } }).join('\n')
  return { pageDicts: pageDicts.length, secret: text.toLowerCase().includes(hex(SECRET)) || text.includes(SECRET) }
}

test('extracting a page that links to a left-out page does not carry that page or its content along (Codex review 2)', async () => {
  const bytes = await linkedDocument(), pages = await inspectPages(bytes, 'base')
  const output = await PDFDocument.load(await exportPageDocument(bytes, [], pages, [], { pageId: [pages[0].id, pages[2].id] }))
  expect(output.getPageCount()).toBe(2)
  expect(inspect(output)).toEqual({ pageDicts: 2, secret: false })
  // The link to a page that comes along keeps its target; the others lose only theirs.
  const annots = output.getPage(0).node.Annots()!.asArray().map(item => output.context.lookup(item, PDFDict))
  expect(annots).toHaveLength(4)
  expect(annots[3].lookup(PDFName.of('Dest'))?.toString()).toContain(output.getPage(1).ref.toString())
  expect(annots.slice(0, 2).every(annot => !annot.has(PDFName.of('Dest')) && !annot.has(PDFName.of('A')))).toBe(true)
  const next = annots[2].lookup(PDFName.of('A'), PDFDict).lookupMaybe(PDFName.of('Next'), PDFArray)
  expect(next?.size() ?? 0).toBe(0)
})

test('deleting the linked page and exporting the rest carries nothing of it either', async () => {
  const bytes = await linkedDocument(), pages = await inspectPages(bytes, 'base')
  const output = await PDFDocument.load(await composePages(bytes, [], [pages[0], pages[2]]))
  expect(inspect(output)).toEqual({ pageDicts: 2, secret: false })
})

test('an annotation that names a left-out page as its own, or answers one there, loses only that reference', async () => {
  const bytes = await linkedDocument((doc, pages) => {
    const there = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], Contents: PDFString.of(SECRET), P: pages[1].ref }))
    pages[1].node.set(PDFName.of('Annots'), doc.context.obj([there]))
    const reply = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], IRT: there, P: pages[1].ref }))
    pages[0].node.Annots()!.push(reply)
  })
  const pages = await inspectPages(bytes, 'base')
  const saved = await exportPageDocument(bytes, [], pages, [], { pageId: [pages[0].id] })
  expect(Buffer.from(saved).toString('latin1')).not.toContain(SECRET)
  expect(inspect(await PDFDocument.load(saved))).toEqual({ pageDicts: 1, secret: false })
})

test('anything else that still reaches a left-out page refuses the extraction instead of copying it', async () => {
  const bytes = await linkedDocument((doc, pages) => {
    const odd = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [0, 0, 10, 10], Custom: { Somewhere: pages[1].ref } }))
    pages[0].node.Annots()!.push(odd)
  })
  const pages = await inspectPages(bytes, 'base')
  await expect(exportPageDocument(bytes, [], pages, [], { pageId: [pages[0].id] })).rejects.toThrow(/nicht mitkommt|left out/)
})

test('shared resources and links between chosen pages stay as they are', async () => {
  const bytes = await linkedDocument(), pages = await inspectPages(bytes, 'base')
  const output = await PDFDocument.load(await exportPageDocument(bytes, [], pages, [], { pageId: [pages[0].id, pages[2].id] }))
  const fonts = output.getPages().map(page => (page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).values()[0]).toString())
  expect(fonts[0]).toBe(fonts[1])
  expect(output.getPages().every(page => page.node instanceof PDFPageLeaf)).toBe(true)
})

/** Page 2 also holds a form field whose value is the secret; `refer` lets page 1 point at its widget. */
async function fieldDocument(refer: (doc: PDFDocument, pages: PDFPage[], widget: ReturnType<PDFDocument['context']['getObjectRef']>) => void) {
  return linkedDocument((doc, pages) => {
    const field = doc.getForm().createTextField('Geheim')
    field.setText(SECRET); field.addToPage(pages[1], { x: 20, y: 100, width: 200, height: 24 })
    const kept = doc.getForm().createTextField('Offen')
    kept.setText('ja'); kept.addToPage(pages[0], { x: 20, y: 100, width: 200, height: 24 })
    refer(doc, pages, doc.context.getObjectRef(field.acroField.getWidgets()[0].dict))
  })
}

test('a kept reply to a left-out page\'s form widget loses that reference: the widget and its value stay behind (Gemini council 5)', async () => {
  const bytes = await fieldDocument((doc, pages, widget) => {
    const reply = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], Contents: PDFString.of('ok'), IRT: widget, Popup: widget }))
    pages[0].node.Annots()!.push(reply)
  })
  const pages = await inspectPages(bytes, 'base')
  const saved = await exportPageDocument(bytes, [], pages, [], { pageId: [pages[0].id] })
  expect(Buffer.from(saved).toString('latin1')).not.toContain(SECRET)
  const output = await PDFDocument.load(saved)
  expect(inspect(output)).toEqual({ pageDicts: 1, secret: false })
  expect(output.getForm().getFields().map(field => field.getName())).toEqual(['Offen'])
})

test('a kept action that hides a left-out page\'s form widget refuses instead of copying it with its value', async () => {
  const bytes = await fieldDocument((doc, pages, widget) => {
    const hide = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'Hide', T: widget } }))
    pages[0].node.Annots()!.push(hide)
  })
  const pages = await inspectPages(bytes, 'base')
  await expect(exportPageDocument(bytes, [], pages, [], { pageId: [pages[0].id] })).rejects.toThrow(/nicht mitkommt|left out/)
})
