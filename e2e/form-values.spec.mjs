// Boxes that share a field name and lists with separate values, in the app: what is clicked is what the exported file holds,
// by keyboard too, and the file opened again shows it.
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectErrors, pdfInput } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const n = PDFName.of, STATES = ['ledig', 'verheiratet', 'geschieden']
async function application() {
  const doc = await PDFDocument.create(), page = doc.addPage([600, 800]), font = await doc.embedFont(StandardFonts.Helvetica), form = doc.getForm()
  page.drawText('Antrag', { x: 40, y: 755, size: 20, font })
  form.createTextField('Name').addToPage(page, { x: 40, y: 690, width: 250, height: 28 })
  const parent = doc.context.nextRef()
  const kids = STATES.map((state, index) => {
    const mark = () => doc.context.register(doc.context.formXObject([], { BBox: doc.context.obj([0, 0, 18, 18]) }))
    page.drawText(state, { x: 70, y: 634 - 30 * index, size: 11, font })
    const widget = doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [40, 630 - 30 * index, 58, 648 - 30 * index], F: 4, AS: 'Off', AP: { N: { [state]: mark(), Off: mark() } } })
    widget.set(n('Parent'), parent)
    const ref = doc.context.register(widget)
    page.node.addAnnot(ref)
    return ref
  })
  doc.context.assign(parent, doc.context.obj({ FT: 'Btn', T: PDFString.of('Familienstand'), V: 'Off', Kids: kids }))
  const list = (name, flags, y, value) => {
    const ref = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Ch', Ff: flags, T: PDFString.of(name), Rect: [40, y, 240, y + 26], F: 4, DA: PDFString.of('/Helv 10 Tf 0 g'),
      ...(value ? { V: PDFString.of(value) } : {}), Opt: [['AT', 'Austria'], ['DE', 'Deutschland']].map(pair => pair.map(text => PDFString.of(text))) }))
    page.node.addAnnot(ref)
    return ref
  }
  for (const ref of [parent, list('Land', 1 << 17, 500, 'AT'), list('Geburtsland', (1 << 17) | (1 << 18), 450)]) form.acroForm.addField(ref)
  return Buffer.from(await doc.save({ updateFieldAppearances: false }))
}
async function fieldsIn(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  try {
    const widgets = (await (await (await task.promise).getPage(1)).getAnnotations()).filter(item => item.subtype === 'Widget')
    return Object.groupBy(widgets, widget => widget.fieldName)
  } finally { await task.destroy() }
}

test('form-values', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true }), errors = []
  collectErrors(p, errors)
  const on = p.locator('.pages'), box = state => on.getByRole('checkbox', { name: `Familienstand: ${state}`, exact: true })
  const ticked = () => Promise.all(STATES.map(state => box(state).isChecked()))
  const country = on.getByRole('combobox', { name: 'Land', exact: true }), typed = on.getByRole('textbox', { name: 'Geburtsland', exact: true })
  const shown = () => country.evaluate(select => select.selectedOptions[0].textContent)
  const open = async (name, buffer) => { await pdfInput(p).setInputFiles({ name, mimeType: 'application/pdf', buffer }); await box('ledig').waitFor() }
  const save = async file => {
    const download = p.waitForEvent('download')
    await p.getByRole('button', { name: 'Exportieren', exact: true }).click()
    await confirmDefaultExport(p)
    const path = join(process.env.SMOKE_ARTIFACT_DIR ?? '.', file)
    await (await download).saveAs(path)
    return readFileSync(path)
  }
  try {
    await p.goto(baseURL ?? 'http://localhost:5199')
    await open('antrag.pdf', await application())
    await box('verheiratet').click()
    assert.deepEqual(await ticked(), [false, true, false], 'only the clicked box is ticked')
    await box('verheiratet').click()
    assert.deepEqual(await ticked(), [false, false, false], 'a second click unticks it')
    await box('ledig').focus(); await p.keyboard.press('Space')
    await p.keyboard.press('Tab'); await p.keyboard.press('Space')
    assert.deepEqual(await ticked(), [false, true, false], 'the keyboard moves the tick from one box to the next')

    assert.equal(await shown(), 'Austria', 'the list shows the text for the value in the file')
    await country.selectOption({ label: 'Deutschland' })
    await typed.click(); await p.keyboard.type('DE')
    assert.equal(await typed.inputValue(), 'DE', 'text being typed never turns into an entry of the list')
    await typed.fill('Deutschland')
    await on.getByRole('textbox', { name: 'Name', exact: true }).fill('Łukasz Mu\u0308ller')

    const bytes = await save('ausgefuellt.pdf'), fields = await fieldsIn(bytes)
    assert.deepEqual(fields.Familienstand.map(widget => widget.fieldValue), ['Off', 'verheiratet', 'Off'])
    const group = (await PDFDocument.load(bytes)).getForm().getField('Familienstand').acroField
    assert.equal(String(group.dict.get(n('V'))), '/verheiratet')
    const states = group.getWidgets().map(widget => String(widget.getAppearanceState()))
    assert.deepEqual(states, ['/Off', '/verheiratet', '/Off'])
    assert.deepEqual([fields.Land[0].fieldValue, fields.Geburtsland[0].fieldValue, fields.Name[0].fieldValue], [['DE'], ['DE'], 'Łukasz Müller'])

    await p.reload()
    await open('ausgefuellt.pdf', bytes)
    assert.deepEqual(await ticked(), [false, true, false], 'the exported file shows the same box')
    assert.deepEqual([await shown(), await typed.inputValue()], ['Deutschland', 'Deutschland'])
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})
