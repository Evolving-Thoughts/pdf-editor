import { describe, expect, test } from 'vitest'
import { degrees, PDFDocument, PDFHexString, PDFName, PDFString, PDFTextField, PDFCheckBox, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { CommandStack } from '../../src/core/commands'
import { addFields, drawnField, FIELD_SIZE, fieldNameFrom, makeField, renameField, setFieldValue, uncovered } from '../../src/core/formFields/fields'
import { placeLabel, placementAt } from '../../src/core/placing'
import { msg, say } from '../../src/i18n'
import { uniqueFieldName } from '../../src/core/pdf/addedFields'
import { runExport } from '../../src/core/pdf/exportPipeline'
import { outputSignature } from '../../src/core/pdf/signedSources'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { inspectNativeForms } from '../../src/core/pdf/acroForm'
import { moved, resized } from '../../src/core/objectGeometry'
import { editAreas } from '../../src/core/sourceText/paragraphLocks'
import type { EditorState, FieldOverlay } from '../../src/core/model'
import { rotatePage } from './singleCommands'
import { serveFontFiles } from './fontFiles'

const encodeImage = () => { throw new Error('not used') }

async function plainForm(withField = false) {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Name:', { x: 60, y: 700, size: 11, font })
  page.drawLine({ start: { x: 100, y: 698 }, end: { x: 300, y: 698 }, thickness: 0.8 })
  page.drawRectangle({ x: 60, y: 650, width: 10, height: 10, borderWidth: 0.8 })
  if (withField) doc.getForm().createTextField('Name').addToPage(page, { x: 60, y: 500, width: 200, height: 20 })
  return doc.save()
}

async function stateFor(bytes: Uint8Array): Promise<EditorState> {
  return { pages: await inspectPages(bytes, 'original'), overlays: [] }
}

const field = (state: EditorState, shape: Partial<FieldOverlay> & Pick<FieldOverlay, 'field'>) =>
  makeField({ pageId: state.pages![0].id, x: 100, y: 698, width: 200, height: 16, ...shape })

serveFontFiles()

describe('T39.4: form fields on the foil', () => {
  test('the name comes from the caption', () => {
    expect(fieldNameFrom('Name:')).toBe('Name')
    expect(fieldNameFrom('Geburtsdatum ______')).toBe('Geburtsdatum')
    expect(fieldNameFrom('Ort ........')).toBe('Ort')
    expect(fieldNameFrom('□ ja')).toBe('ja')
    expect(uniqueFieldName('Name', new Set(['Name', 'Name 2']))).toBe('Name 3')
    expect(uniqueFieldName('Geb.-Datum', new Set())).toBe('Geb_-Datum')
  })

  test('placing, typing, renaming and undo: each one step, typing in one visit merges', async () => {
    const state = await stateFor(await plainForm()), stack = new CommandStack(state)
    const name = field(state, { field: 'text', name: 'Name' })
    stack.execute(addFields([name]))
    stack.execute(setFieldValue(state, name.id, 'A', 'visit-1'))
    stack.execute(setFieldValue(state, name.id, 'Ad', 'visit-1'))
    stack.execute(setFieldValue(state, name.id, 'Ada', 'visit-1'))
    stack.execute(renameField(state, name.id, 'Vorname:')!)
    const now = () => state.overlays[0] as FieldOverlay
    expect(now()).toMatchObject({ value: 'Ada', name: 'Vorname' })
    stack.undo()
    expect(now().name).toBe('Name')
    stack.undo()
    expect(now().value).toBe('')
    stack.undo()
    expect(state.overlays).toEqual([])
    stack.redo(); stack.redo()
    expect(now().value).toBe('Ada')
    expect(() => setFieldValue(state, name.id, true, 'x')).toThrow()
  })

  test('moving and resizing keep it on the page; a page turn keeps it upright and swaps its sides', async () => {
    const state = await stateFor(await plainForm())
    const box = field(state, { field: 'checkbox', x: 60, y: 650, width: 10, height: 10 })
    expect(moved(box, { dx: -100, dy: 0 }, { width: 595, height: 842 }).x).toBe(0)
    const grown = resized(box, 'ne', { dx: 10, dy: 2 }, { width: 595, height: 842 })
    expect(grown.width).toBeCloseTo(grown.height)
    const line = field(state, { field: 'text', x: 100, y: 698, width: 200, height: 16 })
    state.overlays = [line]
    const stack = new CommandStack(state)
    stack.execute(rotatePage(state, state.pages![0].id, true))
    const turned = state.overlays[0] as FieldOverlay
    expect(turned).toMatchObject({ width: 16, height: 200 })
    expect(turned.x + turned.width / 2).toBeCloseTo(698 + 8)
    expect(turned.y + turned.height / 2).toBeCloseTo(595 - 200)
  })

  test('„Text ändern“ treats a new field as an edit on the page: it locks what it covers', async () => {
    const state = await stateFor(await plainForm())
    state.overlays = [field(state, { field: 'text', name: 'Name' })]
    const areas = editAreas(state, state.pages![0].id)
    expect(areas).toHaveLength(1)
    expect(areas[0]).toMatchObject({ kind: 'field', name: { kind: 'field', excerpt: 'Name' } })
    expect(areas[0].box.left).toBeLessThanOrEqual(100)
    expect(areas[0].box.right).toBeGreaterThanOrEqual(300)
  })
})

describe('T39.4: export writes real fields', () => {
  async function exported(state: EditorState, original: Uint8Array) {
    return (await runExport({ original, state, size: { mode: 'none' } }, encodeImage)).original
  }

  test('the exported file holds fillable AcroForm fields with names and values; reopened, the editor shows them again', async () => {
    const original = await plainForm(true), state = await stateFor(original)
    state.overlays = [
      { ...field(state, { field: 'text', name: 'Name' }), value: 'Ada Lovelace' },
      { ...field(state, { field: 'checkbox', name: 'ja', x: 60, y: 650, width: 10, height: 10 }), value: true },
      field(state, { field: 'text', name: 'Ort', y: 600 }),
    ]
    const bytes = await exported(state, original)
    const doc = await PDFDocument.load(bytes)
    const fields = doc.getForm().getFields()
    // The document's own „Name“ stays; the new one gets its own name.
    expect(fields.map(f => f.getName()).sort()).toEqual(['Name', 'Name 2', 'Ort', 'ja'])
    const name = doc.getForm().getField('Name 2') as PDFTextField
    expect(name).toBeInstanceOf(PDFTextField)
    expect(name.getText()).toBe('Ada Lovelace')
    expect((doc.getForm().getField('ja') as PDFCheckBox).isChecked()).toBe(true)
    const rect = name.acroField.getWidgets()[0].getRectangle()
    expect(rect).toMatchObject({ x: expect.closeTo(100, 1), y: expect.closeTo(698, 1), width: expect.closeTo(200, 1), height: expect.closeTo(16, 1) })

    // A second program: pdf.js sees fillable widgets with an appearance.
    const task = getDocument({ data: bytes.slice() }), pdf = await task.promise
    const widgets = (await (await pdf.getPage(1)).getAnnotations()).filter(a => a.subtype === 'Widget')
    await task.destroy()
    expect(widgets.map(w => w.fieldName).sort()).toEqual(['Name', 'Name 2', 'Ort', 'ja'])
    expect(widgets.find(w => w.fieldName === 'Name 2')).toMatchObject({ fieldType: 'Tx', fieldValue: 'Ada Lovelace', readOnly: false, hasAppearance: true })
    expect(widgets.find(w => w.fieldName === 'ja')).toMatchObject({ fieldType: 'Btn', checkBox: true })

    // Opened again, the fields are native fields of the file and keep their values.
    const again = await inspectPages(bytes, 'original')
    const { widgets: native } = await inspectNativeForms(bytes, [], again)
    expect(native.find(w => w.name === 'Name 2')?.value).toBe('Ada Lovelace')
    expect(native.find(w => w.name === 'ja')?.value).toBe(true)
  })

  test('a value no font can write stops the export with a message, it is never changed to „?“ (Review Codex 8)', async () => {
    const original = await plainForm(), state = await stateFor(original)
    state.overlays = [{ ...field(state, { field: 'text', name: 'Name' }), value: 'Łukasz 日本' }]
    await expect(exported(state, original)).rejects.toThrow(say(msg('export.fieldCharacters', 'Name', '日 本')))
    // Letters beyond Western Europe come from a bundled font.
    state.overlays = [{ ...field(state, { field: 'text', name: 'Name' }), value: 'Łukasz Z\u0307ółć' }]
    expect(((await PDFDocument.load(await exported(state, original))).getForm().getField('Name') as PDFTextField).getText()).toBe('Łukasz Żółć')
    // German umlauts and ß are in the font and stay as typed.
    state.overlays = [{ ...field(state, { field: 'text', name: 'Name' }), value: 'Jürgen Weiß' }]
    const doc = await PDFDocument.load(await exported(state, original))
    expect((doc.getForm().getField('Name') as PDFTextField).getText()).toBe('Jürgen Weiß')
  })

  test('a new field leaves the document\'s own fields as they are: no new appearance for them, no font error (Gemini review 4)', async () => {
    const doc = await PDFDocument.load(await plainForm())
    const own = doc.getForm().createTextField('Ort')
    own.addToPage(doc.getPage(0), { x: 60, y: 500, width: 200, height: 20 })
    // Filled by another program in letters Helvetica cannot write, shown by the viewer (NeedAppearances), no appearance of its own.
    const widget = own.acroField.getWidgets()[0]
    widget.dict.delete(PDFName.of('AP'))
    own.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Łódź'))
    doc.getForm().acroForm.dict.set(PDFName.of('NeedAppearances'), doc.context.obj(true))
    const original = await doc.save({ updateFieldAppearances: false }), state = await stateFor(original)
    state.overlays = [{ ...field(state, { field: 'text', name: 'Name' }), value: 'Ada' }]
    const out = await PDFDocument.load(await exported(state, original))
    expect((out.getForm().getField('Name') as PDFTextField).getText()).toBe('Ada')
    expect(out.getForm().getField('Name').acroField.getWidgets()[0].getAppearances()?.normal).toBeDefined()
    const ort = out.getForm().getField('Ort') as PDFTextField
    expect(ort.getText()).toBe('Łódź')
    expect(ort.acroField.getWidgets()[0].getAppearances()).toBeUndefined()
  })

  test('a field in a signed document is refused by the export itself, not only by the tool (Review Codex 9)', async () => {
    const doc = await PDFDocument.load(await plainForm())
    const signature = doc.context.register(doc.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', Contents: PDFHexString.of('00') }))
    const sig = doc.context.register(doc.context.obj({ FT: 'Sig', T: PDFString.of('Unterschrift'), V: signature }))
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [sig], SigFlags: 3 }))
    const original = await doc.save(), state = await stateFor(original)
    state.overlays = [{ ...field(state, { field: 'text', name: 'Name' }), value: 'X' }]
    await expect(exported(state, original)).rejects.toThrow(say(msg('fields.refusal.signed')))
    // Without the foil nothing is added, and the export goes through.
    await expect(runExport({ original, state, size: { mode: 'none' }, foil: false }, encodeImage)).resolves.toBeTruthy()
  })

  test('a field set upright on a turned page is upright when the file is opened again; /MK /R turns counterclockwise (Gemini review 11)', async () => {
    for (const turn of [90, 180, 270]) {
      const doc = await PDFDocument.create(); doc.addPage([595, 842]).setRotation(degrees(turn))
      const original = await doc.save(), state = await stateFor(original)
      state.overlays = [{ ...field(state, { field: 'text', name: 'Name', x: 100, y: 100 }), value: 'Ada' }]
      const bytes = await exported(state, original)
      const { widgets } = await inspectNativeForms(bytes, [], await inspectPages(bytes, 'original'))
      expect(widgets.map(w => w.rotation), `/Rotate ${turn}`).toEqual([0])
    }
    // A widget turned by itself on an upright page: /MK /R 90 reads as a quarter turn to the left.
    const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
    doc.getForm().createTextField('Seitlich').addToPage(page, { x: 100, y: 100, width: 20, height: 120, rotate: degrees(90) })
    const bytes = await doc.save()
    expect((await inspectNativeForms(bytes, [], await inspectPages(bytes, 'original'))).widgets.map(w => w.rotation)).toEqual([270])
  })

  test('a field never goes into an XFA form, also when it came by Strg+V from another document (Gemini review 7)', async () => {
    const doc = await PDFDocument.load(await plainForm(true))
    doc.getForm().acroForm.dict.set(PDFName.of('XFA'), PDFString.of('<xdp:xdp/>'))
    const original = await doc.save({ updateFieldAppearances: false }), state = await stateFor(original)
    // Opened as the app opens it: no page tree change, so nothing else would rebuild or refuse the file.
    state.pages = state.pages!.map(page => ({ ...page, hasXfa: undefined }))
    state.overlays = [{ ...field(state, { field: 'text', name: 'Neu' }), value: 'X' }]
    await expect(exported(state, original)).rejects.toThrow(say(msg('fields.refusal.xfa')))
  })

  test('one rule for the whole output: a signed source anywhere in it refuses new fields, on any page (Review Codex r2 6)', async () => {
    const signedDoc = await PDFDocument.load(await plainForm())
    const signature = signedDoc.context.register(signedDoc.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', Contents: PDFHexString.of('00') }))
    const sig = signedDoc.context.register(signedDoc.context.obj({ FT: 'Sig', T: PDFString.of('Unterschrift'), V: signature }))
    signedDoc.catalog.set(PDFName.of('AcroForm'), signedDoc.context.obj({ Fields: [sig], SigFlags: 3 }))
    const signed = await signedDoc.save(), unsigned = await plainForm()
    // Signed original with an unsigned page appended; the field lies on the appended page.
    const state = await stateFor(signed)
    const appended = (await inspectPages(unsigned, 'Beilage.pdf', 'beilage'))[0]
    state.pages = [...state.pages!, appended]
    state.pageSources = [{ id: 'beilage', bytes: unsigned.slice().buffer }]
    state.overlays = [{ ...makeField({ pageId: appended.id, x: 100, y: 698, width: 200, height: 16, field: 'text', name: 'Name' }), value: 'X' }]
    expect(await outputSignature(signed, state.pageSources, state.pages)).toBe('signed')
    await expect(exported(state, signed)).rejects.toThrow(say(msg('fields.refusal.signed')))
    // The other way round: unsigned original, signed page inserted, field on the original.
    const other = await stateFor(unsigned)
    const inserted = (await inspectPages(signed, 'Signiert.pdf', 'signiert'))[0]
    other.pages = [...other.pages!, inserted]
    other.pageSources = [{ id: 'signiert', bytes: signed.slice().buffer }]
    other.overlays = [{ ...field(other, { field: 'text', name: 'Name' }), value: 'X' }]
    await expect(exported(other, unsigned)).rejects.toThrow(say(msg('fields.refusal.signed')))
    // A corrected page counts with the source it came from.
    const corrected = await stateFor(unsigned)
    corrected.pages = [{ ...corrected.pages![0], revisionOf: 'signiert' }]
    expect(await outputSignature(unsigned, [{ id: 'signiert', bytes: signed.slice().buffer }], corrected.pages)).toBe('signed')
    expect(await outputSignature(unsigned, [], (await stateFor(unsigned)).pages!)).toBe('unsigned')
  })

  test('on a turned page the field lies where it is seen and its text stands upright', async () => {
    const original = await plainForm(), state = await stateFor(original)
    state.overlays = [{ ...field(state, { field: 'text', name: 'Name' }), value: 'X' }]
    new CommandStack(state).execute(rotatePage(state, state.pages![0].id, true))
    const doc = await PDFDocument.load(await exported(state, original))
    const widget = doc.getForm().getField('Name').acroField.getWidgets()[0]
    expect(widget.getRectangle()).toMatchObject({ x: expect.closeTo(100, 1), y: expect.closeTo(698, 1), width: expect.closeTo(200, 1), height: expect.closeTo(16, 1) })
    expect(widget.getAppearanceCharacteristics()?.getRotation()).toBe(90)
  })
})

describe('T39.4: the tool „Formularfeld“ and covered suggestions', () => {
  const page = { width: 595, height: 842 }
  test('a drag gives the box between its ends, a checkbox square; a click and Enter the starting size, on the page', () => {
    const drawn = drawnField('text', 'p', [{ x: 300, y: 500 }, { x: 100, y: 480 }], page)
    expect([drawn.x, drawn.y, drawn.width, drawn.height]).toEqual([100, 480, 200, 20])
    const box = drawnField('checkbox', 'p', [{ x: 10, y: 10 }, { x: 18, y: 24 }], page)
    expect([box.width, box.height]).toEqual([14, 14])
    const clicked = drawnField('text', 'p', [{ x: 590, y: 5 }], page)
    expect([clicked.width, clicked.height]).toEqual([FIELD_SIZE.text.width, FIELD_SIZE.text.height])
    expect(clicked.x + clicked.width).toBeLessThanOrEqual(page.width)
    expect(clicked.y).toBeGreaterThanOrEqual(0)
    const made = placementAt('field', { pageId: 'p', page, point: { x: 300, y: 400 }, via: 'key' }, { fieldKind: 'checkbox' } as never)
    expect(made?.kind).toBe('overlay')
    const field = made?.kind === 'overlay' ? made.overlays[0] as FieldOverlay : null
    expect(field).toMatchObject({ kind: 'field', field: 'checkbox', x: 294, y: 394, width: 12, height: 12, value: false })
    expect(say(placeLabel('field', 1))).toBe('Formularfeld setzen')
  })

  test('a field over a suggestion covers it; one beside it does not', () => {
    const suggestion = (left: number) => ({ id: String(left), rect: { left, top: 100, right: left + 200, bottom: 118 } })
    const field = makeField({ field: 'text', pageId: 'p', x: 110, y: 842 - 120, width: 190, height: 20 })
    expect(uncovered([suggestion(100), suggestion(350)], [field], 'p', 842).map(s => s.id)).toEqual(['350'])
    expect(uncovered([suggestion(100)], [field], 'other', 842)).toHaveLength(1)
  })
})
