import { expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString, type PDFObject } from 'pdf-lib'
import { EditorStore } from '../../src/core/editorStore'
import { foilItems } from '../../src/core/foil'
import { formKey, setNativeFieldValue, shownFieldValue, type NativeFieldValue } from '../../src/core/forms'
import { inspectNativeForms } from '../../src/core/pdf/acroForm'
import { exportPageDocument, inspectPages } from '../../src/core/pdf/pageOperations'
import { sayText } from '../../src/i18n'

const n = PDFName.of, NAME = 'Familienstand', KEY = formKey('original', NAME)
interface Group { states: (string | null)[]; opt?: string[]; value?: string | PDFObject; on?: number; radio?: boolean; pages?: number[]; offStream?: boolean }

/** One field, one widget per entry of `states` (its on-state as written in the file), drawn by the file itself. */
async function group({ states, opt, value, on, radio, pages = [], offStream = true }: Group) {
  const doc = await PDFDocument.create()
  for (let i = 0; i <= Math.max(0, ...pages); i++) doc.addPage([400, 400])
  const stream = () => doc.context.register(doc.context.formXObject([], { BBox: doc.context.obj([0, 0, 12, 12]) }))
  const parent = doc.context.nextRef()
  const kids = states.map((state, index) => {
    const normal = doc.context.obj({})
    if (state !== null) normal.set(n(state), stream())
    if (offStream) normal.set(n('Off'), stream())
    const widget = doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [50, 300 - 30 * index, 62, 312 - 30 * index], F: 4 })
    widget.set(n('AS'), n(index === on ? state! : 'Off'))
    if (state !== null) widget.set(n('AP'), doc.context.obj({ N: normal }))
    widget.set(n('Parent'), parent)
    const ref = doc.context.register(widget)
    doc.getPage(pages[index] ?? 0).node.addAnnot(ref)
    return ref
  })
  const field = doc.context.obj({ FT: 'Btn', T: PDFString.of(NAME), Kids: kids, Ff: radio ? 1 << 15 : 0 })
  if (value !== undefined) field.set(n('V'), typeof value === 'string' ? n(value) : value)
  if (opt) field.set(n('Opt'), doc.context.obj(opt.map(text => PDFString.of(text))))
  doc.context.assign(parent, field)
  doc.catalog.set(n('AcroForm'), doc.context.obj({ Fields: [parent] }))
  const bytes = await doc.save({ updateFieldAppearances: false }), plan = await inspectPages(bytes, 'form')
  return { bytes, plan, widgets: (await inspectNativeForms(bytes, [], plan)).widgets }
}
type Loaded = Awaited<ReturnType<typeof group>>
const ticked = ({ widgets }: Loaded, value?: NativeFieldValue) =>
  widgets.map(widget => { const shown = shownFieldValue(widget, value); return widget.option === undefined ? shown === true : shown === widget.option })
async function written({ bytes, plan }: Loaded, value: NativeFieldValue, pageId?: string) {
  const doc = await PDFDocument.load(await exportPageDocument(bytes, [], plan, [], { formValues: { [KEY]: value }, pageId }))
  const { acroField } = doc.getForm().getField(NAME)
  return { V: acroField.dict.get(n('V'))?.toString(), AS: acroField.getWidgets().map(w => w.dict.get(n('AS'))!.toString()), field: acroField.dict,
    states: acroField.getWidgets().map(w => (w.dict.lookup(n('AP'), PDFDict).lookup(n('N')) as PDFDict).keys().map(String)) }
}
const three = { states: ['ledig', 'verheiratet', 'geschieden'] }

test('boxes that share a name but not a value: the one ticked is written, and unticking it empties the field', async () => {
  const form = await group({ ...three, value: 'Off' }), store = new EditorStore()
  store.restore({ overlays: [], pages: form.plan })
  expect(form.widgets.map(widget => [widget.kind, widget.option])).toEqual([['checkbox', 'ledig'], ['checkbox', 'verheiratet'], ['checkbox', 'geschieden']])
  store.dispatch(setNativeFieldValue(store.state, form.widgets[1], 'verheiratet'))
  expect(ticked(form, store.state.formValues?.[KEY])).toEqual([false, true, false])
  expect(await written(form, store.state.formValues![KEY])).toMatchObject({ V: '/verheiratet', AS: ['/Off', '/verheiratet', '/Off'] })
  store.dispatch(setNativeFieldValue(store.state, form.widgets[1], ''))
  expect(await written(form, store.state.formValues![KEY])).toMatchObject({ V: '/Off', AS: ['/Off', '/Off', '/Off'] })
  expect(() => setNativeFieldValue(store.state, form.widgets[1], 'verwitwet')).toThrow(/Checkbox/)
})

test('a file already filled in shows the box it ticks, also when only the box says so or the value is a text', async () => {
  expect(ticked(await group({ ...three, value: 'verheiratet', on: 1 }))).toEqual([false, true, false])
  expect(ticked(await group({ ...three, on: 2 }))).toEqual([false, false, true])
  expect(ticked(await group({ ...three, value: PDFString.of('verheiratet'), on: 1 }))).toEqual([false, true, false])
  expect(ticked(await group({ ...three, value: 'Off' }))).toEqual([false, false, false])
})

test('boxes with the same value go on and off together', async () => {
  const form = await group({ states: ['ja', 'nein', 'ja'], value: 'nein', on: 1 })
  expect(ticked(form, 'ja')).toEqual([true, false, true])
  expect(await written(form, 'ja')).toMatchObject({ V: '/ja', AS: ['/ja', '/Off', '/ja'] })
})

test('one box stays true or false, also with several places or a value only the box carries', async () => {
  const form = await group({ states: ['1', '1'], value: 'Off' })
  expect(form.widgets.map(widget => [widget.option, widget.value])).toEqual([[undefined, false], [undefined, false]])
  expect(await written(form, true)).toMatchObject({ V: '/1', AS: ['/1', '/1'] })
  expect(await written(await group({ states: ['1'], value: '1', on: 0 }), false)).toMatchObject({ V: '/Off', AS: ['/Off'] })
})

test('a draft from before that only says „ticked“ does not guess which box of a group was meant', async () => {
  const form = await group({ ...three, value: 'geschieden', on: 2 })
  expect(ticked(form, true)).toEqual([false, false, true])
  expect(await written(form, true)).toMatchObject({ V: '/geschieden', AS: ['/Off', '/Off', '/geschieden'] })
  expect(await written(form, false)).toMatchObject({ V: '/Off', AS: ['/Off', '/Off', '/Off'] })
})

test('values with escaped bytes are written exactly as the file names them and read as letters', async () => {
  const form = await group({ states: ['Nicht#20verh.', 'geh#F6rt', 'geh#C3#B6rt'], value: 'Off' })
  expect(form.widgets[0].options?.map(option => option.label)).toEqual(['Nicht verh.', 'gehört', 'gehört'])
  for (const [index, name] of ['/Nicht#20verh.', '/geh#F6rt', '/geh#C3#B6rt'].entries()) {
    const { V, AS } = await written(form, form.widgets[index].option!)
    expect([V, AS[index]]).toEqual([name, name])
  }
})

for (const radio of [false, true]) test(`${radio ? 'radio buttons' : 'boxes'} numbered in the file take their value from /Opt, also when two share it`, async () => {
  const form = await group({ states: ['0', '1', '2'], opt: ['ledig', 'verheiratet', 'geschieden'], value: '1', on: 1, radio })
  expect(form.widgets.map(widget => widget.option)).toEqual(['ledig', 'verheiratet', 'geschieden'])
  expect(ticked(form)).toEqual([false, true, false])
  expect(await written(form, 'geschieden')).toMatchObject({ V: '/2', AS: ['/Off', '/Off', '/2'] })
  const twins = await group({ states: ['0', '1', '2'], opt: ['ja', 'nein', 'ja'], value: 'Off', radio })
  expect(new Set(twins.widgets.map(widget => widget.option)).size).toBe(3)
  expect(await written(twins, twins.widgets[0].option!)).toMatchObject({ V: '/0', AS: ['/0', '/Off', '/Off'] })
  expect(await written(twins, twins.widgets[2].option!)).toMatchObject({ V: '/2', AS: ['/Off', '/Off', '/2'] })
  // What a draft from before stored: the text of /Opt.
  expect(await written(twins, 'nein')).toMatchObject({ V: '/1' })
})

test('radio buttons stay in step when one has no value of its own or /Opt is too short', async () => {
  const form = await group({ states: ['a', 'b', 'c'], opt: ['nur eins'], value: 'Off', radio: true })
  expect(form.widgets.map(widget => widget.option)).toEqual(['a', 'b', 'c'])
  expect(await written(form, 'c')).toMatchObject({ V: '/c', AS: ['/Off', '/Off', '/c'] })
})

test('extracting a page drops the /Opt entries of the boxes left behind', async () => {
  const form = await group({ states: ['0', '1', '2'], opt: ['ledig', 'verheiratet', 'geschieden'], pages: [0, 1, 1], value: 'Off' })
  const { V, AS, field } = await written(form, 'geschieden', form.plan[1].id)
  expect([V, AS]).toEqual(['/2', ['/Off', '/2']])
  expect(field.lookup(n('Opt'), PDFArray).asArray().map(text => (text as PDFString).decodeText())).toEqual(['verheiratet', 'geschieden'])
})

test('a box the file draws itself keeps its look, even without a drawing for „off“', async () => {
  const { states } = await written(await group({ ...three, value: 'Off', offStream: false }), 'ledig')
  expect(states).toEqual([['/ledig'], ['/verheiratet'], ['/geschieden']])
})

test('the foil names the box that is ticked, at its place', async () => {
  const form = await group({ ...three, value: 'Off' }), state = { overlays: [], pages: form.plan }
  const [item] = foilItems({ ...state, formValues: { [KEY]: 'verheiratet' } }, form.widgets)
  expect([sayText(item.detail), item.at.y, item.checkbox]).toEqual(['Seite 1 · verheiratet', 282, true])
  expect(foilItems({ ...state, formValues: { [KEY]: '' } }, form.widgets)).toEqual([])
  expect(foilItems({ ...state, formValues: { [KEY]: true } }, form.widgets)).toEqual([])
})
