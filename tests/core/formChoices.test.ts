import { expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFStream, PDFString, decodePDFRawStream, PDFRawStream, type PDFObject } from 'pdf-lib'
import { foilItems } from '../../src/core/foil'
import { formKey, shownFieldValue, validateFieldValue, type NativeFieldValue } from '../../src/core/forms'
import { inspectNativeForms } from '../../src/core/pdf/acroForm'
import { exportPageDocument, inspectPages } from '../../src/core/pdf/pageOperations'
import { sayText } from '../../src/i18n'

const n = PDFName.of, KEY = formKey('original', 'Land')
const COMBO = 1 << 17, EDIT = 1 << 18, MULTI = 1 << 21
type Pair = [string, string]
const LANDS: Pair[] = [['AT', 'Österreich'], ['DE', 'Deutschland'], ['CH', 'Schweiz']]

async function choice(options: (Pair | string)[], { flags = COMBO, value, chosen }: { flags?: number; value?: PDFObject; chosen?: number[] } = {}) {
  const doc = await PDFDocument.create(), page = doc.addPage([400, 400])
  const field = doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Ch', Ff: flags, T: PDFString.of('Land'), Rect: [50, 250, 200, 350], F: 4, DA: PDFString.of('/Helv 10 Tf 0 g'),
    Opt: options.map(option => typeof option === 'string' ? PDFHexString.fromText(option) : option.map(text => PDFHexString.fromText(text))) as never })
  if (value) field.set(n('V'), value)
  if (chosen) field.set(n('I'), doc.context.obj(chosen))
  const ref = doc.context.register(field)
  page.node.addAnnot(ref)
  doc.catalog.set(n('AcroForm'), doc.context.obj({ Fields: [ref], DA: PDFString.of('/Helv 10 Tf 0 g') }))
  const bytes = await doc.save({ updateFieldAppearances: false }), plan = await inspectPages(bytes, 'form')
  return { bytes, plan, widget: (await inspectNativeForms(bytes, [], plan)).widgets[0] }
}
type Loaded = Awaited<ReturnType<typeof choice>>
const labels = ({ widget }: Loaded, value?: NativeFieldValue) =>
  [shownFieldValue(widget, value)].flat().map(shown => widget.options!.find(option => option.value === shown)?.label ?? shown)

async function written({ bytes, plan }: Loaded, value: NativeFieldValue) {
  const out = await exportPageDocument(bytes, [], plan, [], { formValues: { [KEY]: value } }), doc = await PDFDocument.load(out)
  const field = doc.getForm().getField('Land').acroField.dict, V = field.lookup(n('V'))
  const text = (item: unknown) => (item as PDFString | PDFHexString).decodeText()
  const stream = (field.lookup(n('AP'), PDFDict).lookup(n('N')) as PDFStream)
  const code = new TextDecoder().decode(decodePDFRawStream(stream as PDFRawStream).decode())
  return { V: V === undefined ? undefined : V instanceof PDFArray ? V.asArray().map(text) : text(V),
    I: field.lookupMaybe(n('I'), PDFArray)?.asArray().map(item => (item as PDFNumber).asNumber()),
    drawn: [...code.matchAll(/<([0-9A-F]*)> Tj/g)].map(match => Buffer.from(match[1], 'hex').toString('latin1')).filter(Boolean),
    marked: [...code.matchAll(/0\.6\d* 0\.75\d* 0\.85\d* rg/g)].length,
    again: await choiceAgain(out) }
}
const choiceAgain = async (bytes: Uint8Array) => {
  const plan = await inspectPages(bytes, 'again')
  return labels({ bytes, plan, widget: (await inspectNativeForms(bytes, [], plan)).widgets[0] })
}

test('a list with separate values writes the value and shows its text, on screen and drawn', async () => {
  const form = await choice(LANDS, { value: PDFString.of('AT') })
  expect(form.widget.options).toEqual([{ value: 'AT', label: 'Österreich' }, { value: 'DE', label: 'Deutschland' }, { value: 'CH', label: 'Schweiz' }])
  expect(labels(form)).toEqual(['Österreich'])
  expect(await written(form, 'DE')).toMatchObject({ V: 'DE', I: undefined, drawn: ['Deutschland'], again: ['Deutschland'] })
  expect(await written(form, '')).toMatchObject({ V: undefined, drawn: [] })
  expect(() => validateFieldValue(form.widget, 'Deutschland')).toThrow(/auswahl/)
})

test('a draft or a file that holds the shown text is read as the value behind it', async () => {
  const form = await choice(LANDS)
  expect(labels(form, 'Deutschland')).toEqual(['Deutschland'])
  expect(shownFieldValue(form.widget, ['Deutschland'])).toEqual(['DE'])
  expect(await written(form, ['Deutschland'])).toMatchObject({ V: 'DE' })
  expect(shownFieldValue((await choice(LANDS, { value: PDFString.of('Schweiz') })).widget, undefined)).toEqual(['CH'])
})

test('several choices write their values in the order of the list with their places', async () => {
  const form = await choice(LANDS, { flags: MULTI, value: PDFString.of('DE') })
  expect(await written(form, ['CH', 'AT'])).toMatchObject({ V: ['AT', 'CH'], I: [0, 2], marked: 2, drawn: ['Österreich', 'Deutschland', 'Schweiz'], again: ['Österreich', 'Schweiz'] })
  expect(await written(form, [])).toMatchObject({ V: undefined, I: undefined, marked: 0 })
})

test('two entries that show the same text stay two entries', async () => {
  const form = await choice([['100', 'Neustadt'], ['200', 'Neustadt'], ['300', 'Altstadt']], { flags: 0 })
  expect(await written(form, '200')).toMatchObject({ V: '200', marked: 1 })
  expect(new Set(form.widget.options!.map(option => option.value)).size).toBe(3)
})

test('two entries with the same value are told apart by their place', async () => {
  const twins: Pair[] = [['', 'Bitte wählen'], ['x', 'Rot'], ['x', 'Blau'], ['x', 'Blau']], form = await choice(twins)
  expect(new Set(form.widget.options!.map(option => option.value)).size).toBe(4)
  expect(labels(form)).toEqual([])
  expect(await written(form, form.widget.options![2].value)).toMatchObject({ V: 'x', I: [2], drawn: ['Blau'], again: ['Blau'] })
  expect(await written(form, form.widget.options![1].value)).toMatchObject({ V: 'x', I: [1], drawn: ['Rot'], again: ['Rot'] })
  expect(await written(form, '')).toMatchObject({ V: '', drawn: ['Bitte wählen'], again: ['Bitte wählen'] })
  // Places that do not belong to the value are stale.
  expect(labels(await choice(LANDS, { value: PDFString.of('DE'), chosen: [0] }))).toEqual(['Deutschland'])
})

test('an editable list takes an entry by its text and any other text as typed', async () => {
  const form = await choice(LANDS, { flags: COMBO | EDIT, value: PDFString.of('DE') })
  expect(labels(form)).toEqual(['Deutschland'])
  expect(await written(form, 'Schweiz')).toMatchObject({ V: 'CH', drawn: ['Schweiz'] })
  expect(await written(form, 'Liechtenstein')).toMatchObject({ V: 'Liechtenstein', drawn: ['Liechtenstein'], again: ['Liechtenstein'] })
})

test('a plain list works as before, and the foil names what is shown', async () => {
  expect(await written(await choice(['Rot', 'Blau']), 'Blau')).toMatchObject({ V: 'Blau', drawn: ['Blau'] })
  const form = await choice(LANDS, { value: PDFString.of('AT') }), state = { overlays: [], pages: form.plan }
  expect(sayText(foilItems({ ...state, formValues: { [KEY]: 'DE' } }, [form.widget])[0].detail)).toBe('Seite 1 · Deutschland')
  expect(foilItems({ ...state, formValues: { [KEY]: 'AT' } }, [form.widget])).toEqual([])
})

test('an entry is found by its text even when that text is the value of another entry', async () => {
  const children: Pair[] = [['0', '1'], ['1', '2'], ['2', '3']]
  for (const flags of [COMBO, COMBO | EDIT]) {
    const form = await choice(children, { flags, value: PDFString.of('2') })
    expect(labels(form)).toEqual(['3'])
    // Typed, or chosen in a draft from before, which holds the shown text.
    expect(labels(form, '2')).toEqual(['2'])
    expect(await written(form, '2')).toMatchObject({ V: '1', drawn: ['2'], again: ['2'] })
    for (const [index, [value, label]] of children.entries()) expect(await written(form, form.widget.options![index].value)).toMatchObject({ V: value, drawn: [label], again: [label] })
  }
})

test('places outside the list are ignored', async () => {
  expect(labels(await choice(LANDS, { value: PDFString.of(''), chosen: [-1] }))).toEqual([''])
})
