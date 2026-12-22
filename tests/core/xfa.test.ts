// XFA beside ordinary fields (most forms of public authorities): the app offers to leave the XFA out of its working copy.
import { expect, test } from 'vitest'
import { PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { hasUsableFields, withoutXfa } from '../../src/core/pdf/xfa'
import { inspectNativeForms } from '../../src/core/pdf/acroForm'
import { inspectPages, preparePages } from '../../src/core/pdf/pageOperations'
import { runExport } from '../../src/core/pdf/exportPipeline'
import { DocumentSession } from '../../src/core/documentSession'
import { EditorStore } from '../../src/core/editorStore'
import { formKey } from '../../src/core/forms'
import type { PdfHandle } from '../../src/core/pdf/loadPdf'

const key = PDFName.of
type Kind = 'hybrid' | 'dynamic' | 'noFields' | 'signed' | 'plain'
async function form(kind: Kind) {
  const doc = await PDFDocument.create(), page = doc.addPage([400, 500])
  const acro = doc.getForm()
  if (kind !== 'noFields') acro.createTextField('Name').addToPage(page, { x: 40, y: 400, width: 200, height: 24 })
  const root = acro.acroForm.dict
  if (kind !== 'plain') root.set(key('XFA'), doc.context.obj([PDFString.of('datasets'), doc.context.register(doc.context.flateStream('<xfa:data>Geheimer Altwert</xfa:data>'))]))
  if (kind === 'dynamic') doc.catalog.set(key('NeedsRendering'), doc.context.obj(true))
  if (kind === 'signed') {
    const field = doc.context.register(doc.context.obj({ FT: 'Sig', T: PDFString.of('Unterschrift'), V: { Type: 'Sig' } }))
    acro.acroForm.addField(field)
  }
  doc.catalog.set(key('Perms'), doc.context.obj({ UR3: { Type: 'Sig' } }))
  return doc.save({ updateFieldAppearances: false, useObjectStreams: false })
}
const root = async (bytes: Uint8Array) => (await PDFDocument.load(bytes, { updateMetadata: false })).catalog

test('only an unsigned form with ordinary fields can do without its XFA', async () => {
  const answers = await Promise.all((['hybrid', 'dynamic', 'noFields', 'signed', 'plain'] as const).map(async kind => [kind, await hasUsableFields(await form(kind))]))
  expect(Object.fromEntries(answers)).toEqual({ hybrid: true, dynamic: false, noFields: false, signed: false, plain: false })
  expect(await hasUsableFields(new Uint8Array([1, 2, 3]))).toBe(false)
})

test('without the XFA the fields stay, its data is gone from the file, and the input is untouched', async () => {
  const input = await form('hybrid'), before = input.slice()
  const bytes = await withoutXfa(input)
  expect(input).toEqual(before)
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(doc.catalog.lookup(key('AcroForm'), PDFDict).has(key('XFA'))).toBe(false)
  expect(doc.catalog.has(key('Perms'))).toBe(false)
  expect(doc.context.enumerateIndirectObjects().some(([, object]) => object.toString().includes('datasets'))).toBe(false)
  const pages = await inspectPages(bytes, 'a')
  expect(pages[0]).toMatchObject({ hasForms: true })
  expect(pages[0].hasXfa).toBeUndefined()
  expect((await inspectNativeForms(bytes, [], pages)).widgets.map(widget => widget.name)).toEqual(['Name'])
  const state = { pages, overlays: [], formValues: { [formKey('original', 'Name')]: 'Ada' } }
  const { original } = await runExport({ original: bytes, state, size: { mode: 'none' } }, () => { throw new Error('unused') })
  expect((await PDFDocument.load(original)).getForm().getTextField('Name').getText()).toBe('Ada')
})

const handle = (name: string): PdfHandle => ({ fileName: name, pageCount: 1, destroy: async () => undefined }) as unknown as PdfHandle
async function opened(kind: Kind, answer: boolean | (() => boolean | Promise<boolean>)) {
  const asked: string[] = [], session = new DocumentSession(new EditorStore({ overlays: [] }), async name => handle(name))
  const input = await form(kind)
  const result = await session.openFile(new File([input.slice()], 'antrag.pdf'), {
    askPassword: async () => null,
    askFillable: async name => { asked.push(name); return typeof answer === 'function' ? answer() : answer },
  })
  return { session, input, asked, result }
}

test('opening asks once; yes opens the fields, no opens the file as it is', async () => {
  const yes = await opened('hybrid', true)
  expect(yes.asked).toEqual(['antrag.pdf'])
  expect(yes.session.snapshot().state.pages![0]).toMatchObject({ hasForms: true })
  expect((await root(new Uint8Array(yes.session.original!))).lookup(key('AcroForm'), PDFDict).has(key('XFA'))).toBe(false)
  const no = await opened('hybrid', false)
  expect(new Uint8Array(no.session.original!)).toEqual(new Uint8Array(no.input))
  expect(no.session.snapshot().state.pages![0].hasXfa).toBe(true)
  for (const kind of ['dynamic', 'signed', 'plain'] as const) expect((await opened(kind, true)).asked).toEqual([])
})

test('the opening cancelled while the question stands shows nothing', async () => {
  const session = new DocumentSession(new EditorStore({ overlays: [] }), async name => handle(name))
  const result = await session.openFile(new File([(await form('hybrid')).slice()], 'b.pdf'), { askPassword: async () => null, askFillable: async () => { session.cancelOpening(); return true } })
  expect(result).toBe(false)
  expect(session.pdf).toBeNull()
})

test('pages of such a form can be inserted into another document, with their fields', async () => {
  const added = await preparePages(await form('hybrid'), 'antrag.pdf')
  expect(added.pages[0]).toMatchObject({ hasForms: true })
  expect((await root(new Uint8Array(added.source.bytes))).lookup(key('AcroForm'), PDFDict).has(key('XFA'))).toBe(false)
  await expect(preparePages(await form('dynamic'), 'dyn.pdf')).rejects.toThrow(/XFA/)
})

test('nothing to fill in, or a signature named by its parent field, is not offered', async () => {
  const make = async (build: (doc: PDFDocument) => void) => {
    const doc = await PDFDocument.load(await form('noFields')); build(doc)
    // pdf-lib leaves the XFA out as soon as it is asked for the form.
    doc.catalog.lookup(key('AcroForm'), PDFDict).set(key('XFA'), PDFString.of('x'))
    return doc.save({ updateFieldAppearances: false })
  }
  const place = { x: 40, y: 400, width: 200, height: 24 }
  const widget = (doc: PDFDocument, extra: Record<string, unknown>) => { const ref = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 50, 20], ...extra } as never)); doc.getPage(0).node.addAnnot(ref); return ref }
  expect(await hasUsableFields(await make(doc => doc.getForm().createButton('Drucken').addToPage('Drucken', doc.getPage(0), place)))).toBe(false)
  expect(await hasUsableFields(await make(doc => doc.getForm().acroForm.addField(widget(doc, { FT: 'Sig', T: PDFString.of('U') }))))).toBe(false)
  expect(await hasUsableFields(await make(doc => { doc.getForm(); widget(doc, { FT: 'Tx', T: PDFString.of('lose') }) }))).toBe(false)
  expect(await hasUsableFields(await make(doc => doc.getForm().createCheckBox('Ja').addToPage(doc.getPage(0), place)))).toBe(true)
  expect(await hasUsableFields(await make(doc => {
    const acro = doc.getForm(); acro.createTextField('Name').addToPage(doc.getPage(0), place)
    const child = widget(doc, { V: { Type: 'Sig' } }), parent = doc.context.register(doc.context.obj({ FT: 'Sig', T: PDFString.of('U'), Kids: [child] }))
    doc.context.lookup(child, PDFDict).set(key('Parent'), parent); acro.acroForm.addField(parent)
  }))).toBe(false)
})
