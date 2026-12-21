// T38: „Text ändern“ on pages with ordinary form fields. Fields are obstacles, and a
// correction keeps every field, its value and its links through export.
import { expect, test } from 'vitest'
import { decodePDFRawStream, PDFCheckBox, PDFDocument, PDFRawStream, PDFTextField, StandardFonts } from 'pdf-lib'
import { inspectPageSource, previewPageSource } from '../../src/core/sourceText/mixedPdf'
import { inspectPages, exportPageDocument, keepsPageTree } from '../../src/core/pdf/pageOperations'
import { inspectNativeForms } from '../../src/core/pdf/acroForm'
import { sourceTextRefusal } from '../../src/core/sourceText/revision'
import type { DocumentPage, PageSource } from '../../src/core/pages'
import type { FormValues } from '../../src/core/forms'
import { sourceRevision } from './singleCommands'

const PARAGRAPH = 'Please fill in this form carefully and sign it.\nAll fields marked with a star are required.'

/** Two lines at 760 and 744, a field right below them (top 735), a checkbox, and a field on both pages. */
async function formPdf() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const first = doc.addPage([595, 842]), second = doc.addPage([595, 842])
  first.drawText(PARAGRAPH, { x: 50, y: 760, font, size: 12, lineHeight: 16 })
  second.drawText('Second page text.', { x: 50, y: 760, font, size: 12 })
  const form = doc.getForm()
  const name = form.createTextField('name'); name.setText('Ada'); name.addToPage(first, { x: 50, y: 715, width: 300, height: 20, font })
  const shared = form.createTextField('shared'); shared.setText('S')
  shared.addToPage(first, { x: 50, y: 500, width: 200, height: 24, font }); shared.addToPage(second, { x: 50, y: 500, width: 200, height: 24, font })
  form.createCheckBox('agree').addToPage(first, { x: 50, y: 450, width: 18, height: 18 })
  return doc.save()
}
async function paragraph(bytes: Uint8Array) {
  const analysis = await inspectPageSource(bytes, 0), run = analysis.runs.find(r => r.paragraph)!
  return { text: run.paragraph!.text, selection: { digest: analysis.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' as const } }
}
/** The document after one accepted correction of page 1, as the editor holds it. */
async function corrected(bytes: Uint8Array) {
  const pages = await inspectPages(bytes, 'form.pdf'), { text, selection } = await paragraph(bytes)
  const revision = await previewPageSource(bytes, selection, text.replace('carefully', 'well'))
  const state = { overlays: [], pages, pageSources: [] as PageSource[] }
  sourceRevision(state, pages[0].id, revision.slice().buffer as ArrayBuffer).apply(state)
  return { pages: state.pages as DocumentPage[], sources: state.pageSources }
}
async function values(bytes: Uint8Array, pages: DocumentPage[], sources: PageSource[] = []): Promise<FormValues> {
  const { widgets } = await inspectNativeForms(bytes, sources, pages)
  const key = (name: string) => widgets.find(w => w.name === name)!.key
  return { [key('name')]: 'Erika', [key('shared')]: 'Both pages', [key('agree')]: true }
}
function fieldsOf(doc: PDFDocument) {
  return doc.getForm().getFields().map(field => ({
    name: field.getName(),
    value: field instanceof PDFTextField ? field.getText() : field instanceof PDFCheckBox ? field.isChecked() : null,
    at: field.acroField.getWidgets().map(w => {
      const page = doc.getPages().findIndex(p => p.node.Annots()?.asArray().some(a => doc.context.lookup(a) === w.dict))
      const r = w.getRectangle()
      return `${page}:${r.x},${r.y},${r.width},${r.height}`
    }),
  })).sort((a, b) => a.name.localeCompare(b.name))
}
function streamsSay(doc: PDFDocument, word: string) {
  const hex = [...word].map(c => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('')
  return doc.context.enumerateIndirectObjects().some(([, object]) => {
    if (!(object instanceof PDFRawStream)) return false
    let text: string
    try { text = new TextDecoder('latin1').decode(decodePDFRawStream(object).decode()) } catch { return false }
    return text.includes(word) || text.toUpperCase().includes(hex)
  })
}

test('a page with ordinary form fields can be changed; an XFA form stays locked', async () => {
  const pages = await inspectPages(await formPdf(), 'form.pdf')
  expect(pages[0].hasForms).toBe(true)
  expect(sourceTextRefusal({ overlays: [], pages }, pages[0].id)).toBeNull()
  expect(sourceTextRefusal({ overlays: [], pages: [{ ...pages[0], hasXfa: true }] }, pages[0].id)?.reason).toBe('form')
})

test('text may change beside a field but never grow into it', async () => {
  const bytes = await formPdf(), { text, selection } = await paragraph(bytes)
  await expect(previewPageSource(bytes, selection, text.replace('carefully', 'well'))).resolves.toBeInstanceOf(Uint8Array)
  // A third line would run into the field below the paragraph.
  await expect(previewPageSource(bytes, selection, `${text} Every answer is checked by hand before the form is accepted by our office.`)).rejects.toThrow(/nichts verändert/)
})

test('after a correction the fields keep the values entered before it, in the editor and in the export', async () => {
  const bytes = await formPdf(), before = await values(bytes, await inspectPages(bytes, 'form.pdf'))
  const { pages, sources } = await corrected(bytes)
  const { widgets } = await inspectNativeForms(bytes, sources, pages)
  expect(widgets.filter(w => w.pageIndex === 0).every(w => Object.hasOwn(before, w.key))).toBe(true)
  const plain = await PDFDocument.load(await exportPageDocument(bytes, [], await inspectPages(bytes, 'form.pdf'), [], { formValues: before }))
  const out = await PDFDocument.load(await exportPageDocument(bytes, sources, pages, [], { formValues: before }))
  // Same fields, same values, same places as an export without the correction; one field still spans both pages.
  expect(fieldsOf(out)).toEqual(fieldsOf(plain))
  expect(fieldsOf(out).find(f => f.name === 'shared')).toMatchObject({ value: 'Both pages', at: [expect.stringMatching(/^0:/), expect.stringMatching(/^1:/)] })
  expect(fieldsOf(out).map(f => f.name)).toEqual(['agree', 'name', 'shared'])
})

test('a corrected page keeps the document as it was: new text in, old text out, no second copy', async () => {
  const bytes = await formPdf(), { pages, sources } = await corrected(bytes)
  expect(await keepsPageTree(bytes, pages, false)).toBe(true)
  const out = await PDFDocument.load(await exportPageDocument(bytes, sources, pages, []))
  expect(out.getPageCount()).toBe(2)
  expect(streamsSay(await PDFDocument.load(bytes), 'carefully')).toBe(true)
  expect(streamsSay(out, 'carefully')).toBe(false)
  expect((await paragraph(await out.save())).text).toContain('well')
})

test('when pages are rebuilt (order changed) the corrected page still shares its form with the rest', async () => {
  const bytes = await formPdf(), before = await values(bytes, await inspectPages(bytes, 'form.pdf'))
  const { pages, sources } = await corrected(bytes), swapped = [pages[1], pages[0]]
  expect(await keepsPageTree(bytes, swapped, false)).toBe(false)
  const out = await PDFDocument.load(await exportPageDocument(bytes, sources, swapped, [], { formValues: before }))
  expect(fieldsOf(out).map(f => [f.name, f.value])).toEqual([['agree', true], ['name', 'Erika'], ['shared', 'Both pages']])
  expect(fieldsOf(out).find(f => f.name === 'shared')!.at).toHaveLength(2)
  expect(streamsSay(out, 'carefully')).toBe(false)
})

test('a corrected page that is also kept uncorrected as a copy keeps both states', async () => {
  const bytes = await formPdf(), original = await inspectPages(bytes, 'form.pdf')
  const { pages, sources } = await corrected(bytes), both = [pages[0], { ...original[0], id: 'copy' }]
  const out = await PDFDocument.load(await exportPageDocument(bytes, sources, both, []))
  const texts = await Promise.all([0, 1].map(async index => (await inspectPageSource(await out.save(), index)).runs.map(r => r.text).join(' ')))
  expect(texts[0]).toContain('well')
  expect(texts[1]).toContain('carefully')
})
