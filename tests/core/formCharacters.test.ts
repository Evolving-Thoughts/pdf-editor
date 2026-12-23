import { expect, test } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFStream, type PDFTextField } from 'pdf-lib'
import { formKey, type FormValues } from '../../src/core/forms'
import { nativeDisplayFontSize, inspectNativeForms } from '../../src/core/pdf/acroForm'
import { reduceForms } from '../../src/core/pdf/exportCleanup'
import { exportPageDocument, inspectPages } from '../../src/core/pdf/pageOperations'
import { serveFontFiles } from './fontFiles'

serveFontFiles()
const n = PDFName.of
const values = (entries: Record<string, string | string[]>): FormValues => Object.fromEntries(Object.entries(entries).map(([name, value]) => [formKey('original', name), value]))
const place = (index: number) => ({ x: 20, y: 350 - 40 * index, width: 300, height: 30 })

async function form(setup?: (doc: PDFDocument) => void) {
  const doc = await PDFDocument.create(), page = doc.addPage([400, 400]), fields = doc.getForm()
  fields.createTextField('Name').addToPage(page, place(0))
  const second = fields.createTextField('Ort'); second.addToPage(page, place(1))
  const lines = fields.createTextField('Notiz'); lines.enableMultiline(); lines.addToPage(page, place(2))
  const comb = fields.createTextField('IBAN'); comb.setMaxLength(8); comb.enableCombing(); comb.addToPage(page, place(3))
  const land = fields.createDropdown('Land'); land.addOptions(['Česko', 'Österreich']); land.addToPage(page, place(4))
  const free = fields.createDropdown('Frei'); free.addOptions(['a']); free.enableEditing(); free.addToPage(page, place(5))
  setup?.(doc)
  const bytes = await doc.save({ updateFieldAppearances: false }), plan = await inspectPages(bytes, 'form')
  return { bytes, plan }
}
type Loaded = Awaited<ReturnType<typeof form>>
const written = async ({ bytes, plan }: Loaded, entries: Record<string, string | string[]>, turned = false) =>
  exportPageDocument(bytes, [], plan.map(page => ({ ...page, rotation: turned ? 90 : 0 })), [], { formValues: values(entries) })
const text = (doc: PDFDocument, name: string) => (doc.getForm().getField(name) as PDFTextField).getText()
/** What stands on the page once the fields are fixed content: the drawings themselves, read by pdf.js. */
async function drawn(bytes: Uint8Array) {
  const task = getDocument({ data: (await reduceForms(bytes)).bytes, useSystemFonts: true })
  try {
    const items = (await (await (await task.promise).getPage(1)).getTextContent()).items
    return items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('')
  } finally { await task.destroy() }
}

test('a combining mark becomes its letter and a narrow space an ordinary one, in the value and the drawing', async () => {
  const out = await written(await form(), { Name: 'Mu\u0308ller', Ort: '12\u202f€\u20093', Frei: 'Ju\u0308rgen' }), doc = await PDFDocument.load(out)
  expect([text(doc, 'Name'), text(doc, 'Ort'), doc.getForm().getDropdown('Frei').getSelected()]).toEqual(['Müller', '12 € 3', ['Jürgen']])
  expect(await drawn(out)).toMatch(/Müller[^]*12 € 3[^]*Jürgen/)
})

for (const turned of [false, true]) test(`letters Helvetica has not come from another font, the value stays whole${turned ? ', also when the pages are rebuilt' : ''}`, async () => {
  const out = await written(await form(), { Name: 'Łukasz Żółć', Notiz: 'Dvořák\nŐrség am See', IBAN: 'Łódź12', Land: 'Česko' }, turned), doc = await PDFDocument.load(out)
  expect([text(doc, 'Name'), text(doc, 'Notiz'), text(doc, 'IBAN')]).toEqual(['Łukasz Żółć', 'Dvořák\nŐrség am See', 'Łódź12'])
  const shown = (await drawn(out)).replace(/\s+/g, '')
  for (const part of ['ŁukaszŻółć', 'Dvořák', 'ŐrségamSee', 'Łódź12', 'Česko']) expect(shown).toContain(part)
  for (const name of ['Name', 'Notiz', 'IBAN', 'Land']) {
    const drawing = doc.getForm().getField(name).acroField.getWidgets()[0].dict.lookup(n('AP'), PDFDict).lookup(n('N')) as PDFStream
    const fonts = drawing.dict.lookup(n('Resources'), PDFDict).lookup(n('Font'), PDFDict).entries()
    expect(fonts.length).toBeGreaterThan(1)
    for (const [, ref] of fonts) expect(doc.context.lookup(ref as PDFRef)).toBeInstanceOf(PDFDict)
  }
})

test('a character no font has stops the export and is named with its field', async () => {
  const loaded = await form(doc => doc.getForm().getTextField('Ort').acroField.dict.set(n('TU'), PDFHexString.fromText('Wohnort')))
  await expect(written(loaded, { Name: 'Łukasz', Ort: '東京 \ue000x' })).rejects.toThrow('Das Formularfeld „Wohnort“ enthält Zeichen, für die keine Schrift der App eine Form hat: 東 京 U+E000.')
})

test('a field nobody touched never stops the export and is not drawn anew', async () => {
  const loaded = await form(doc => {
    const { acroField } = doc.getForm().getTextField('Ort')
    acroField.dict.set(n('V'), PDFHexString.fromText('東京'))
    acroField.getWidgets()[0].dict.delete(n('AP'))
  })
  const doc = await PDFDocument.load(await written(loaded, { Name: 'Ada' }))
  expect([text(doc, 'Name'), text(doc, 'Ort')]).toEqual(['Ada', '東京'])
  expect(doc.getForm().getTextField('Ort').acroField.getWidgets()[0].dict.has(n('AP'))).toBe(false)
  // Reduced to page content it has to be drawn, and says so.
  await expect(reduceForms(loaded.bytes)).rejects.toThrow('„Ort“')
})

test('the size on screen does not jump when a letter comes that Helvetica has not', async () => {
  const { bytes, plan } = await form(doc => doc.getForm().getTextField('Name').setFontSize(0))
  const field = (await inspectNativeForms(bytes, [], plan)).widgets.find(widget => widget.name === 'Name')!
  expect(nativeDisplayFontSize({ ...field, autoFont: true }, 'Łukasz')).toBe(nativeDisplayFontSize({ ...field, autoFont: true }, 'nukasz'))
})

test('characters without a shape do not stop the export: the value keeps them, the drawing leaves them out', async () => {
  const typed = 'A\u200eB\u202c Nord\u2011Süd', out = await written(await form(), { Name: typed }), doc = await PDFDocument.load(out)
  expect(text(doc, 'Name')).toBe(typed)
  expect(await drawn(out)).toContain('AB Nord-Süd')
})

test('a hidden field whose value cannot be drawn does not stop reducing the form', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([400, 400])
  for (const [index, name] of ['intern', 'offen'].entries()) {
    const field = doc.getForm().createTextField(name)
    field.addToPage(page, place(index))
    field.acroField.dict.set(n('V'), PDFHexString.fromText(index ? 'offen' : 'ש'))
    const [widget] = field.acroField.getWidgets()
    widget.dict.delete(n('AP'))
    if (!index) widget.dict.set(n('F'), doc.context.obj(2))
  }
  const { bytes, fields } = await reduceForms(await doc.save({ updateFieldAppearances: false }))
  expect(fields).toBe(2)
  expect((await PDFDocument.load(bytes)).getForm().getFields()).toEqual([])
})
