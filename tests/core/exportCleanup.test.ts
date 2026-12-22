import { describe, expect, test } from 'vitest'
import { clip, concatTransformationMatrix, decodePDFRawStream, endPath, rectangle, PDFArray, PDFDict, PDFNumber, PDFString, PDFDocument, PDFName, PDFRawStream, PDFStream, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { runExport } from '../../src/core/pdf/exportPipeline'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { readMetadata } from '../../src/core/pdf/metadata'
import { cleanMetadata, reduceForms } from '../../src/core/pdf/exportCleanup'
import { formKey } from '../../src/core/forms'
import { XFA_UNSUPPORTED } from '../../src/core/pages'

import { key, layer, paint } from './layerFixture'

const encodeImage = () => { throw new Error('not used') }
const AUTHOR = 'Erika-Musterfrau-Kanzlei'

async function form() {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  page.drawText('Antrag', { x: 60, y: 780, size: 18, font: await doc.embedFont(StandardFonts.Helvetica) })
  const form = doc.getForm()
  const name = form.createTextField('Name')
  name.addToPage(page, { x: 60, y: 700, width: 240, height: 24 })
  const agreed = form.createCheckBox('Einverstanden')
  agreed.addToPage(page, { x: 60, y: 650, width: 16, height: 16 })
  const city = form.createTextField('Ort')
  city.setText('Ort-vorher-eingetragen')
  city.addToPage(page, { x: 60, y: 600, width: 240, height: 24 })
  doc.setAuthor(AUTHOR)
  doc.setTitle('Antrag-Titel-Geheim')
  doc.setSubject('Betreff-Geheim')
  doc.setKeywords(['Stichwort-Geheim'])
  doc.setCreator('Ersteller-Programm-X')
  doc.setProducer('Hersteller-Programm-Y')
  const xmp = `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"><dc:creator><rdf:Seq><rdf:li>${AUTHOR}</rdf:li></rdf:Seq></dc:creator><xmp:CreatorTool>Ersteller-Programm-X</xmp:CreatorTool><xmpMM:DocumentID>uuid:dokument-id-geheim</xmpMM:DocumentID></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' })))
  page.node.set(PDFName.of('PieceInfo'), doc.context.obj({ Programm: { Private: AUTHOR } }))
  return doc.save()
}

/** Every object and every decodable stream of the file as text: a removed value must be in none of them. */
async function everything(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const parts = [new TextDecoder('latin1').decode(bytes)]
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    parts.push(object.toString())
    if (object instanceof PDFRawStream) try { parts.push(new TextDecoder('latin1').decode(decodePDFRawStream(object).decode())) } catch { /* image data */ }
  }
  return parts.join('\n')
}

async function pageText(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice() })
  const pdf = await task.promise
  const text = (await (await pdf.getPage(1)).getTextContent()).items.map(item => ('str' in item ? item.str : '')).join(' ')
  const annotations = await (await pdf.getPage(1)).getAnnotations()
  await task.destroy()
  return { text, annotations }
}

async function exported(options: { reduceForms?: boolean; cleanMetadata?: boolean }) {
  const original = await form()
  const pages = await inspectPages(original, 'original')
  const formValues = { [formKey('original', 'Name')]: 'Ada Lovelace', [formKey('original', 'Einverstanden')]: true }
  return (await runExport({ original, state: { pages, overlays: [], formValues }, size: { mode: 'none' }, ...options }, encodeImage)).original
}

describe('T39.9: reduce forms', () => {
  test('the exported file has no fields after reducing, and the values are visible page content', async () => {
    const bytes = await exported({ reduceForms: true })
    const doc = await PDFDocument.load(bytes)
    expect(doc.catalog.has(PDFName.of('AcroForm'))).toBe(false)
    expect(doc.getForm().getFields()).toHaveLength(0)
    const { text, annotations } = await pageText(bytes)
    expect(annotations.filter(item => item.subtype === 'Widget')).toEqual([])
    expect(text).toContain('Ada Lovelace')
    expect(text).toContain('Ort-vorher-eingetragen')
    expect(text).toContain('Antrag')
    // The checked box is drawn too: its „on“ appearance is a form on the page.
    const page = doc.getPage(0).node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)
    expect(page?.keys().length).toBeGreaterThanOrEqual(3)
  })

  test('without the switch the fields stay fillable; a file without fields stays as it is', async () => {
    const kept = await PDFDocument.load(await exported({}))
    expect(kept.getForm().getFields().map(field => field.getName()).sort()).toEqual(['Einverstanden', 'Name', 'Ort'])
    const plain = await PDFDocument.create()
    plain.addPage()
    const bytes = await plain.save()
    expect(await reduceForms(bytes)).toEqual({ bytes, fields: 0 })
  })

  test('a hidden field leaves no trace on the page', async () => {
    const doc = await PDFDocument.create(), page = doc.addPage()
    const field = doc.getForm().createTextField('Versteckt')
    field.setText('Unsichtbar-Geheim')
    field.addToPage(page, { x: 20, y: 20, width: 200, height: 20, hidden: true })
    const reduced = await reduceForms(await doc.save())
    expect(reduced.fields).toBe(1)
    expect((await pageText(reduced.bytes)).text).not.toContain('Unsichtbar-Geheim')
  })
})

test('a page whose content leaves its own matrix and clip behind still gets the values where the fields were', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const city = doc.getForm().createTextField('Ort')
  city.setText('Ort-vorher-eingetragen')
  city.addToPage(page, { x: 60, y: 600, width: 240, height: 24 })
  // As some producers write it: a scale and a clip at the end of the content, never restored with Q.
  page.pushOperators(concatTransformationMatrix(0.5, 0, 0, 0.5, 0, 0), rectangle(0, 0, 100, 100), clip(), endPath())
  const reduced = await reduceForms(await doc.save())
  const task = getDocument({ data: reduced.bytes.slice() })
  try {
    const item = (await (await (await task.promise).getPage(1)).getTextContent()).items.find(entry => 'str' in entry && entry.str === 'Ort-vorher-eingetragen')
    expect(item).toBeDefined()
    const [x, y] = (item as { transform: number[] }).transform.slice(4)
    expect(x).toBeGreaterThan(60); expect(x).toBeLessThan(70)
    expect(y).toBeGreaterThan(600); expect(y).toBeLessThan(624)
  } finally { await task.destroy() }
})

test('a ticked box whose state (/AS) is an indirect object is still drawn (Gemini review 9)', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const box = doc.getForm().createCheckBox('Einverstanden')
  box.addToPage(page, { x: 60, y: 600, width: 14, height: 14 })
  box.check()
  box.updateAppearances()
  const widget = box.acroField.getWidgets()[0]
  widget.dict.set(PDFName.of('AS'), doc.context.register(widget.getAppearanceState()!))
  const reduced = await PDFDocument.load((await reduceForms(await doc.save({ updateFieldAppearances: false }))).bytes)
  expect(reduced.getPage(0).node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.keys().length ?? 0).toBe(1)
})

test('a field whose rectangle or appearance box holds numbers behind references is still drawn (Codex review 4)', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const city = doc.getForm().createTextField('Ort')
  city.setText('Ort-vorher-eingetragen')
  city.addToPage(page, { x: 60, y: 600, width: 240, height: 24 })
  city.updateAppearances(await doc.embedFont(StandardFonts.Helvetica))
  const widget = city.acroField.getWidgets()[0]
  const indirect = (list: PDFArray) => list.asArray().forEach((item, index) => list.set(index, doc.context.register(item as PDFNumber)))
  indirect(widget.dict.lookup(PDFName.of('Rect'), PDFArray))
  const appearance = doc.context.lookup(widget.dict.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N')), PDFStream)
  indirect(appearance.dict.lookup(PDFName.of('BBox'), PDFArray))
  const reduced = await reduceForms(await doc.save({ updateFieldAppearances: false }))
  expect(reduced.fields).toBe(1)
  const task = getDocument({ data: reduced.bytes.slice() })
  try {
    const items = (await (await (await task.promise).getPage(1)).getTextContent()).items
    expect(items.some(entry => 'str' in entry && entry.str === 'Ort-vorher-eingetragen')).toBe(true)
  } finally { await task.destroy() }
})

test('a visible field whose placement cannot be read is not dropped silently: reducing refuses with a clear message', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const city = doc.getForm().createTextField('Ort')
  city.setText('Ort-vorher-eingetragen')
  city.addToPage(page, { x: 60, y: 600, width: 240, height: 24 })
  city.updateAppearances(await doc.embedFont(StandardFonts.Helvetica))
  const widget = city.acroField.getWidgets()[0]
  const appearance = doc.context.lookup(widget.dict.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N')), PDFStream)
  appearance.dict.set(PDFName.of('BBox'), doc.context.obj(['kaputt', 0, 240, 24]))
  await expect(reduceForms(await doc.save({ updateFieldAppearances: false }))).rejects.toThrow(/Formularfeld/)
})

test('an XFA form is never reduced: the switch is not offered, and the core refuses it rather than drop /XFA', async () => {
  const { hasForms } = await import('../../src/core/exportChoices')
  const { msg } = await import('../../src/i18n')
  const forms = { kind: 'forms' as const, state: 'present' as const, decision: 'ok' as const, message: msg('export.check.formsKept') }
  const xfa = { kind: 'xfa' as const, state: 'present' as const, decision: 'confirm' as const, message: msg('export.check.formsKept') }
  const report = (assessments: (typeof forms | typeof xfa)[]) => ({ rebuilt: false, textIssues: [], xmpDropped: false, assessments })
  expect(hasForms(report([forms]))).toBe(true)
  expect(hasForms(report([forms, xfa]))).toBe(false)
  expect(hasForms(report([xfa]))).toBe(false)
  expect(hasForms(report([{ ...forms, state: 'unknown' as const } as never, { ...xfa, state: 'unknown' as const } as never]))).toBe(false)
  const doc = await PDFDocument.create(), page = doc.addPage()
  doc.getForm().createTextField('Feld').addToPage(page, { x: 20, y: 20, width: 200, height: 20 })
  doc.getForm().acroForm.dict.set(PDFName.of('XFA'), PDFString.of('<xdp:xdp/>'))
  await expect(reduceForms(await doc.save({ updateFieldAppearances: false }))).rejects.toMatchObject({ msg: XFA_UNSUPPORTED })
})

test('new fields alone (T39.4) are forms too: „Formulare reduzieren“ is offered for a file that had none', async () => {
  const { hasForms } = await import('../../src/core/exportChoices')
  const { preflightExport } = await import('../../src/core/pdf/preflight')
  const doc = await PDFDocument.create(); doc.addPage()
  const original = await doc.save(), pages = await inspectPages(original, 'original')
  const field = { kind: 'field' as const, field: 'text' as const, id: 'f', pageId: pages[0].id, x: 40, y: 40, width: 200, height: 20, name: 'Name', value: 'Ada' }
  expect(hasForms(await preflightExport({ original, state: { pages, overlays: [] } }))).toBe(false)
  expect(hasForms(await preflightExport({ original, state: { pages, overlays: [field] } }))).toBe(true)
})

describe('T39.9: clean metadata', () => {
  test('none of the removed information is left in the exported file: info, XMP, document ID, page metadata', async () => {
    const source = await form()
    // pdf-lib writes the info as UTF-16 hex; the XMP packet holds them as plain text.
    for (const value of [AUTHOR, 'Ersteller-Programm-X', 'dokument-id-geheim']) expect(await everything(source)).toContain(value)
    expect((await readMetadata(source)).fields.title.info).toBe('Antrag-Titel-Geheim')
    const bytes = await exported({ cleanMetadata: true })
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    expect(doc.context.trailerInfo.Info).toBeUndefined()
    expect(doc.context.trailerInfo.ID).toBeUndefined()
    expect(doc.catalog.has(PDFName.of('Metadata'))).toBe(false)
    const after = await everything(bytes)
    for (const value of [AUTHOR, 'Antrag-Titel-Geheim', 'Betreff-Geheim', 'Stichwort-Geheim', 'Ersteller-Programm-X', 'Hersteller-Programm-Y', 'dokument-id-geheim', 'pdf-lib', '/CreationDate', '/ModDate', '/PieceInfo'])
      expect(after, value).not.toContain(value)
    const read = await readMetadata(bytes)
    expect(read.technical).toEqual({})
    expect(Object.values(read.fields).every(field => !field.info && !field.xmp)).toBe(true)
    // What stays: the page, its text and the fillable fields.
    expect(doc.getForm().getFields()).toHaveLength(3)
    expect((await pageText(bytes)).text).toContain('Antrag')
  })

  test('both together: no fields and no information about the file', async () => {
    const bytes = await exported({ reduceForms: true, cleanMetadata: true })
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    expect(doc.catalog.has(PDFName.of('AcroForm'))).toBe(false)
    expect(doc.context.trailerInfo.Info).toBeUndefined()
    expect((await pageText(bytes)).text).toContain('Ada Lovelace')
    expect(await everything(bytes)).not.toContain(AUTHOR)
  })

  test('cleaning twice is the same as once', async () => {
    const once = await cleanMetadata(await form())
    expect(await cleanMetadata(once)).toEqual(once)
  })
})

describe('T39.9: the check names both choices', async () => {
  const { checkWithChoices, choiceLines, hasForms } = await import('../../src/core/exportChoices')
  const { msg, say } = await import('../../src/i18n')
  const report = {
    rebuilt: false, textIssues: [], xmpDropped: true,
    assessments: [{ kind: 'forms' as const, state: 'present' as const, decision: 'ok' as const, message: msg('export.check.formsKept') }],
  }
  test('reduced forms read as such, removed information is listed with what stays, and the XMP warning is no news', () => {
    const none = { reduceForms: false, cleanMetadata: false, password: false }
    expect(checkWithChoices(report, none)).toEqual(report)
    expect(choiceLines(report, none)).toEqual([])
    const both = { reduceForms: true, cleanMetadata: true, password: true }
    const checked = checkWithChoices(report, both)
    expect(checked.assessments[0].message).toEqual(msg('export.check.formsReduced'))
    expect(checked.xmpDropped).toBe(false)
    const lines = choiceLines(report, both).map(line => say(line))
    expect(lines[0]).toMatch(/werden zu festem Seiteninhalt/)
    expect(lines[1]).toMatch(/Autor, Ersteller, Programm.*werden entfernt.*Es bleiben Seiteninhalt.*Lesezeichen, Anhänge und der Dateiname\..*neue Dokument-ID/)
    expect(say(choiceLines(report, { ...none, cleanMetadata: true })[0])).toMatch(/Anhänge, Formularfelder und der Dateiname\.$/)
    // Without fields there is nothing to reduce.
    const formless = { ...report, assessments: [{ ...report.assessments[0], state: 'none' as const }] }
    expect(hasForms(formless)).toBe(false)
    expect(choiceLines(formless, { ...none, reduceForms: true })).toEqual([])
  })
})

describe('Gemini review 11: reducing forms in tagged files and on pages that leave their state changed', () => {
  test('a tagged file keeps no field behind: the structure tree loses its references to the removed widgets', async () => {
    const doc = await PDFDocument.create(), page = doc.addPage([595, 842]), form = doc.getForm()
    const hidden = form.createTextField('Versteckt')
    hidden.setText('VERSTECKT-WERT')
    hidden.addToPage(page, { x: 60, y: 600, width: 240, height: 24, hidden: true })
    const shown = form.createTextField('Sichtbar')
    shown.setText('Sichtbar-Wert')
    shown.addToPage(page, { x: 60, y: 500, width: 240, height: 24 })
    const widgets = page.node.Annots()!.asArray()
    const root = doc.context.nextRef()
    const elements = widgets.map((widget, index) => {
      doc.context.lookup(widget, PDFDict).set(PDFName.of('StructParent'), PDFNumber.of(index))
      return doc.context.register(doc.context.obj({ Type: 'StructElem', S: 'Form', P: root, Pg: page.ref, K: doc.context.obj({ Type: 'OBJR', Obj: widget, Pg: page.ref }) }))
    })
    doc.context.assign(root, doc.context.obj({ Type: 'StructTreeRoot', K: elements, ParentTree: { Nums: elements.flatMap((element, index) => [index, element]) } }))
    doc.catalog.set(PDFName.of('StructTreeRoot'), root)
    const reduced = await reduceForms(await doc.save())
    const out = await PDFDocument.load(reduced.bytes)
    const fields = out.context.enumerateIndirectObjects().map(([, object]) => object)
      .filter(object => object instanceof PDFDict && (object.has(PDFName.of('FT')) || object.has(PDFName.of('V'))))
    expect(fields).toEqual([])
    expect(await everything(reduced.bytes)).not.toContain('VERSTECKT-WERT')
    expect(out.catalog.has(PDFName.of('StructTreeRoot'))).toBe(true)
  })

  // pdf-lib wraps a loaded page's content in q … Q (autoNormalizeCTM): a guard, this was already right.
  test('a page whose content leaves a transformation behind still gets its fields where they were', async () => {
    const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
    // No q … Q around it: the scale stays in force after the page's own content.
    page.pushOperators(concatTransformationMatrix(0.5, 0, 0, 0.5, 0, 0))
    const field = doc.getForm().createTextField('Ort')
    field.setText('Stuttgart')
    field.addToPage(page, { x: 300, y: 600, width: 200, height: 24 })
    const reduced = await PDFDocument.load((await reduceForms(await doc.save())).bytes)
    const task = getDocument({ data: new Uint8Array(await reduced.save()) })
    const pdf = await task.promise
    const items = (await (await pdf.getPage(1)).getTextContent()).items.filter(item => 'str' in item && item.str.includes('Stuttgart'))
    await task.destroy()
    expect(items).toHaveLength(1)
    const [x, y] = (items[0] as { transform: number[] }).transform.slice(4)
    expect(x).toBeGreaterThan(299)
    expect(y).toBeGreaterThan(599)
  })
})

test('a field on a hidden layer stays hidden when forms are reduced, one on a shown layer stays shown', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([300, 200]), hidden = layer(doc, 'Aus'), visible = layer(doc, 'An')
  for (const [name, x, oc] of [['geheim', 20, hidden], ['offen', 160, visible]] as const) {
    const field = doc.getForm().createTextField(name)
    field.setText('MMMMMMMM')
    field.addToPage(page, { x, y: 80, width: 100, height: 24, borderWidth: 0 })
    field.acroField.getWidgets()[0].dict.set(key('OC'), oc)
  }
  doc.catalog.set(key('OCProperties'), doc.context.obj({ OCGs: [hidden, visible], D: { OFF: [hidden] } }))
  const { data, width } = await paint((await reduceForms(await doc.save())).bytes)
  const ink = (from: number, to: number) => { let dark = 0; for (let i = 0; i < data.length; i += 4) { const x = (i / 4) % width; if (x >= from && x < to && data[i] < 128) dark++ } return dark }
  expect(ink(0, 140)).toBe(0)
  expect(ink(150, 300)).toBeGreaterThan(50)
})
