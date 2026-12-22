import { hiddenLayers } from '../../src/core/pdf/optionalContent'
import { preflightExport } from '../../src/core/pdf/preflight'
import type { PageSource } from '../../src/core/pages'
import { expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString, StandardFonts, PDFRawStream, decodePDFRawStream, rgb, type PDFObject } from 'pdf-lib'
import { composePages, exportPageDocument, inspectPages, preparePages } from '../../src/core/pdf/pageOperations'
import { normalizeA4 } from '../../src/core/pdf/normalizeA4'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import type { DocumentPage } from '../../src/core/pages'
import { nodeEnv } from './redactionEnv'
import { key, layer, paint, shown, square } from './layerFixture'
import { sourceRevision } from './singleCommands'

/** Page 1: plain, "Entwurf" (off), "Lösung" (on). Page 2: plain and "Zweite" (off). Page 3: text. */
async function layered(change?: (doc: PDFDocument, layers: PDFRef[], config: PDFDict) => void) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const [first, second, third] = [1, 2, 3].map(() => doc.addPage([200, 200]))
  const layers = ['Entwurf', 'Loesung', 'Zweite'].map(name => layer(doc, name))
  square(first, 0); square(first, 1, layers[0]); square(first, 2, layers[1])
  square(second, 0); square(second, 1, layers[2])
  third.drawText('Geheimnis', { x: 20, y: 150, size: 12, font })
  const config = doc.context.obj({ OFF: [layers[0], layers[2]], Order: layers, Name: PDFString.of('Ansicht'), Creator: PDFString.of('Zeichner') })
  doc.catalog.set(key('OCProperties'), doc.context.obj({ OCGs: layers, D: config }))
  change?.(doc, layers, config)
  const bytes = await doc.save({ useObjectStreams: false })
  return { bytes, pages: await inspectPages(bytes, 'a.pdf') }
}
async function read(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes), properties = doc.catalog.lookupMaybe(key('OCProperties'), PDFDict)
  const nameOf = (item: unknown): unknown => {
    const object = doc.context.lookup(item as PDFRef)
    if (object instanceof PDFDict) return (object.lookup(key('Name')) as PDFString).decodeText()
    if (object instanceof PDFArray) return object.asArray().map(nameOf)
    return object instanceof PDFString || object instanceof PDFHexString ? `"${object.decodeText()}"` : object?.toString()
  }
  const config = properties?.lookup(key('D'), PDFDict), list = (dict: PDFDict | undefined, name: string) => (dict?.has(key(name)) ? nameOf(dict.get(key(name))) : undefined)
  return { doc, config, groups: list(properties, 'OCGs'), off: list(config, 'OFF'), order: list(config, 'Order'), choices: list(config, 'RBGroups'), locked: list(config, 'Locked') }
}
/** All objects of a file and what its streams hold. */
const everything = async (file: Uint8Array) => (await PDFDocument.load(file)).context.enumerateIndirectObjects().map(([, object]) =>
  object.toString() + (object instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(object).decode()).toString('latin1') : '')).join('\n')
const secret = { id: 'm', x: 15, y: 145, width: 90, height: 30, fill: 'black' as const }

test('a hidden layer stays hidden when another page is deleted, and only layers in use arrive', async () => {
  const { bytes, pages } = await layered()
  expect(await shown(bytes)).toEqual([true, false, true])
  const output = await composePages(bytes, [], [pages[0], pages[2]])
  expect(await shown(output)).toEqual([true, false, true])
  expect((await paint(output)).data).toEqual((await paint(bytes)).data)
  expect(await read(output)).toMatchObject({ groups: ['Entwurf', 'Loesung'], off: ['Entwurf'], order: ['Entwurf', 'Loesung'] })
})

test('hidden layers stay hidden after turning, moving, inserting and extracting pages', async () => {
  const { bytes, pages } = await layered(), other = await layered((doc, layers, config) => {
    config.set(key('BaseState'), key('OFF')); config.delete(key('OFF')); config.set(key('ON'), doc.context.obj([layers[0]]))
  })
  const turned = await composePages(bytes, [], pages.map((page, index) => (index === 2 ? { ...page, rotation: 90 } : page)))
  expect([await shown(turned), await shown(turned, 1, 2)]).toEqual([[true, false, true], [true, false]])
  const inserted = await preparePages(other.bytes, 'b.pdf')
  const merged = await composePages(bytes, [inserted.source], [pages[1], inserted.pages[0], pages[0]])
  expect([await shown(merged, 0, 2), await shown(merged, 1), await shown(merged, 2)]).toEqual([[true, false], [true, true, false], [true, false, true]])
  expect(await read(merged)).toMatchObject({ groups: ['Entwurf', 'Loesung', 'Zweite', 'Entwurf', 'Loesung'], off: ['Entwurf', 'Zweite', 'Loesung'] })
  const extracted = await exportPageDocument(bytes, [], pages, [], { pageId: [pages[1].id] })
  expect(await shown(extracted, 0, 2)).toEqual([true, false])
  expect(await read(extracted)).toMatchObject({ groups: ['Zweite'], off: ['Zweite'] })
})

test('a corrected page, alone or beside its uncorrected copy, keeps its layers', async () => {
  const { bytes, pages } = await layered()
  const state = { overlays: [], pages: [...pages], pageSources: [] }
  sourceRevision(state, pages[0].id, (await (await PDFDocument.load(bytes)).save()).slice().buffer).apply(state)
  const corrected = (state.pages as DocumentPage[])[0]
  const moved = await composePages(bytes, state.pageSources, [pages[2], corrected])
  expect(await shown(moved, 1)).toEqual([true, false, true])
  const both = await composePages(bytes, state.pageSources, [corrected, { ...pages[0], id: 'copy' }])
  expect([await shown(both), await shown(both, 1)]).toEqual([[true, false, true], [true, false, true]])
})

test('memberships, expressions, form XObjects and annotations count as use', async () => {
  const { bytes, pages } = await layered((doc, layers, config) => {
    const page = doc.getPage(0), extra = ['VE', 'Formular', 'Notiz'].map(name => layer(doc, name))
    doc.catalog.lookup(key('OCProperties'), PDFDict).set(key('OCGs'), doc.context.obj([...layers, ...extra]))
    config.set(key('OFF'), doc.context.obj([layers[0], layers[2], ...extra]))
    // Shown while "Loesung" is off, or while "VE" is on: neither holds.
    square(page, 0, doc.context.register(doc.context.obj({ Type: 'OCMD', OCGs: [layers[1]], P: 'AllOff' })))
    square(page, 3, doc.context.obj({ Type: 'OCMD', VE: ['And', layers[1], ['Not', extra[0]]] }))
    const form = doc.context.register(doc.context.flateStream('1 0 0 rg 0 0 40 40 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 40, 40], OC: extra[1] }))
    page.node.setXObject(key('Fx'), form)
    page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [10, 10, 50, 50], OC: extra[2] })))
    page.node.set(key('Contents'), doc.context.obj([...page.node.Contents()!.asArray(), doc.context.register(doc.context.flateStream('q 1 0 0 1 10 40 cm /Fx Do Q'))]))
  })
  const output = await composePages(bytes, [], pages.slice(0, 1))
  expect((await paint(output)).data).toEqual((await paint(bytes)).data)
  expect(await shown(output, 0, 4)).toEqual(await shown(bytes, 0, 4))
  expect(await read(output)).toMatchObject({ groups: ['Entwurf', 'Loesung', 'VE', 'Formular', 'Notiz'], off: ['Entwurf', 'VE', 'Formular', 'Notiz'] })
})

test('the panel tree, choices, locks and automatic states are cut down to the carried layers', async () => {
  const { bytes, pages } = await layered((doc, layers, config) => {
    config.set(key('Order'), doc.context.obj([layers[2], [layers[0]], [PDFString.of('Gruppe'), layers[1], [layers[2]]], [PDFString.of('Leer'), layers[2]]]))
    config.set(key('RBGroups'), doc.context.obj([[layers[0], layers[1], layers[2]], [layers[0], layers[2]]]))
    config.set(key('Locked'), doc.context.obj([layers[0], layers[2]]))
    config.set(key('AS'), doc.context.obj([{ Event: 'Print', Category: ['Print'], OCGs: [layers[1], layers[2]] }, { Event: 'View', Category: ['View'], OCGs: [layers[2]] }]))
  })
  const result = await read(await composePages(bytes, [], [pages[0]]))
  expect(result).toMatchObject({ order: ['Entwurf', ['"Gruppe"', 'Loesung']], choices: [['Entwurf', 'Loesung']], locked: ['Entwurf'] })
  const events = result.config!.lookup(key('AS'), PDFArray)
  expect(events.size()).toBe(1)
  expect(events.lookup(0, PDFDict).lookup(key('OCGs'), PDFArray).size()).toBe(1)
})

test('a layer whose intent the file counts keeps its say in the rebuilt file', async () => {
  const { bytes, pages } = await layered((doc, layers, config) => {
    config.set(key('Intent'), key('Design'))
    doc.context.lookup(layers[0], PDFDict).set(key('Intent'), key('Design'))
  })
  const { doc, groups } = await read(await composePages(bytes, [], [pages[0]]))
  expect(groups).toEqual(['Entwurf', 'Loesung'])
  const intents = doc.catalog.lookup(key('OCProperties'), PDFDict).lookup(key('OCGs'), PDFArray).asArray().map(ref => doc.context.lookup(ref, PDFDict).get(key('Intent'))?.toString())
  expect(intents).toEqual(['/View', '/Design'])
})

test('a document without layers gets none, and unused layers do not arrive', async () => {
  const { bytes, pages } = await layered()
  expect((await PDFDocument.load(await composePages(bytes, [], [pages[2]]))).catalog.has(PDFName.of('OCProperties'))).toBe(false)
})

test('bringing pages to A4 keeps hidden layers hidden, also in the export after it', async () => {
  const { bytes, pages } = await layered()
  const prepared = await normalizeA4({ original: bytes, state: { overlays: [], pages: [pages[2], pages[0]], pageSources: [] } })
  const direct = await PDFDocument.load(prepared.source.bytes)
  expect(direct.catalog.has(key('OCProperties'))).toBe(true)
  const output = await composePages(bytes, [prepared.source], prepared.pages)
  expect((await read(output)).off).toEqual(['Entwurf'])
  const reds = (image: { data: Uint8ClampedArray }) => image.data.filter((value, at) => at % 4 === 1 && value === 0 && image.data[at - 1] === 255).length
  // Two of three squares, enlarged to A4 width.
  const side = 40 * 595.28 / 200
  expect(reds(await paint(output, 1)) / (side * side)).toBeCloseTo(2, 1)
})

test('redacting another page keeps layers hidden but takes every name and note about them along', async () => {
  const { bytes, pages } = await layered((doc, layers, config) => {
    config.set(key('Order'), doc.context.obj([[PDFString.of('Vertraulich Gruppe'), ...layers]]))
    config.set(key('AS'), doc.context.obj([{ Event: 'Print', Category: ['Print', 'User'], OCGs: [layers[1]] }]))
    const drawn = doc.context.lookup(layers[1], PDFDict), name = doc.context.register(PDFString.of('Vertraulich indirekt'))
    drawn.set(key('Name'), name)
    drawn.set(key('Private'), PDFString.of('Vertraulich privat'))
    drawn.set(key('Usage'), doc.context.obj({ CreatorInfo: { Creator: PDFString.of('Vertraulich Programm'), Subtype: 'Artwork' }, User: { Type: 'Ind', Name: PDFString.of('Vertraulich Person') }, Print: { PrintState: 'OFF', Subtype: 'VertraulichArt' } }))
  })
  const run = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [{ ...secret, pageId: pages[2].id }] }, nodeEnv())
  const redacted = new Uint8Array(run.source.bytes)
  expect(run.plans.map(plan => plan.kind)).toEqual(['precise'])
  const output = await composePages(bytes, [run.source], run.replacements, { secure: true })
  for (const file of [redacted, output]) {
    expect([await shown(file), await shown(file, 1, 2)]).toEqual([[true, false, true], [true, false]])
    expect((await paint(file)).data).toEqual((await paint(bytes)).data)
    const { doc, groups, off, order } = await read(file)
    expect({ groups, off, order }).toEqual({ groups: ['#1', '#2', '#3'], off: ['#1', '#3'], order: ['#1', '#2', '#3'] })
    const everything = doc.context.enumerateIndirectObjects().map(([, object]) => object.toString()).join('\n')
    expect(everything).not.toMatch(/Vertraulich|Entwurf|Loesung|Zweite|Zeichner|Ansicht|\/User\s/)
    expect(everything).toMatch(/\/PrintState \/OFF/)
  }
  // What stays unseen in a redacted file is asked about; an ordinary export has nothing to say.
  const asked = async (state: { pages: DocumentPage[]; pageSources: PageSource[] }) => (await preflightExport({ original: bytes, state: { overlays: [], ...state } })).assessments.find(item => item.kind === 'hiddenLayers')
  expect(await asked({ pages: run.replacements, pageSources: [run.source] })).toMatchObject({ state: 'present', decision: 'confirm' })
  expect(await asked({ pages, pageSources: [] })).toBeUndefined()
})

test('a redacted page as an image shows no hidden layer, also in a document whose pages were moved', async () => {
  const { bytes, pages } = await layered((doc) => {
    // A dashed curve through the area: this page can only be redacted as an image.
    const page = doc.getPage(0)
    page.node.set(key('Contents'), doc.context.obj([...page.node.Contents()!.asArray(), doc.context.register(doc.context.flateStream('[3 3] 0 d 10 155 m 50 175 100 135 150 155 c S'))]))
  })
  const run = await prepareRedaction(bytes, { overlays: [], pages: [pages[1], pages[0]], pageSources: [], redactions: [{ ...secret, pageId: pages[0].id }] }, nodeEnv(72))
  expect(run.plans.map(plan => plan.kind)).toEqual(['raster'])
  const file = new Uint8Array(run.source.bytes)
  expect([await shown(file, 0, 2), await shown(file, 1)]).toEqual([[true, false], [true, false, true]])
  expect((await read(file)).groups).toEqual(['#1'])
})

test('what is hidden under an area is removed, what is hidden beside it stays in the file and stays hidden; an image keeps neither', async () => {
  for (const kind of ['precise', 'raster'] as const) {
    const { bytes, pages } = await layered((doc, layers) => {
      const page = doc.getPage(0), font = page.node.newFontDictionary('F', doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' })))
      page.node.lookup(key('Resources'), PDFDict).lookup(key('Properties'), PDFDict).set(key('Hid'), layers[0])
      const text = `/OC /Hid BDC BT ${font} 12 Tf 20 150 Td (Darunter) Tj ET BT ${font} 12 Tf 20 50 Td (Daneben) Tj ET EMC${kind === 'raster' ? ' [3 3] 0 d 10 155 m 50 175 100 135 150 155 c S' : ''}`
      page.node.set(key('Contents'), doc.context.obj([...page.node.Contents()!.asArray(), doc.context.register(doc.context.flateStream(text))]))
    })
    const run = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [{ ...secret, pageId: pages[0].id }] }, nodeEnv(72))
    expect(run.plans.map(plan => plan.kind)).toEqual([kind])
    const view = await nodeEnv().open(new Uint8Array(run.source.bytes)), texts = (await view.text(0)).map(fragment => fragment.text)
    await view.destroy()
    expect(texts).toEqual(kind === 'precise' ? ['Daneben'] : [])
    const { data, width } = await paint(new Uint8Array(run.source.bytes))
    const ink = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (data[(y * width + x) * 4 + 2] < 128) return true; return false }
    expect(ink(15, 90, 140, 155)).toBe(false)
  }
})

test('whatever hides content counts as a hidden layer, however the file says so', async () => {
  const cases: Record<string, (doc: PDFDocument, on: PDFRef) => PDFObject> = {
    shown: (_, on) => on,
    'shown by a condition': (doc, on) => doc.context.obj({ Type: 'OCMD', OCGs: [on], P: 'AllOn', VE: ['And', on] }),
    'off on screen': doc => layer(doc, 'Vermerk', { Usage: doc.context.obj({ View: { ViewState: 'OFF' }, Print: { PrintState: 'ON' } }) }),
    'off on paper': doc => layer(doc, 'Vermerk', { Usage: doc.context.obj({ Print: { PrintState: 'OFF' } }) }),
    'unless all are off': (doc, on) => doc.context.obj({ Type: 'OCMD', OCGs: on, P: 'AllOff' }),
    'negated expression': (doc, on) => doc.context.register(doc.context.obj({ Type: 'OCMD', VE: ['Or', ['Not', on]] })),
  }
  const found: Record<string, [boolean, boolean]> = {}
  for (const [name, target] of Object.entries(cases)) {
    const doc = await PDFDocument.create(), page = doc.addPage([200, 200]), on = layer(doc, 'An'), drawn = target(doc, on)
    square(page, 0, drawn)
    doc.catalog.set(key('OCProperties'), doc.context.obj({ OCGs: drawn instanceof PDFRef && drawn !== on && name.startsWith('off') ? [on, drawn] : [on], D: {} }))
    const bytes = await doc.save({ useObjectStreams: false })
    found[name] = [(await shown(bytes, 0, 1))[0], hiddenLayers(await PDFDocument.load(bytes)) > 0]
  }
  expect(found).toEqual({ shown: [true, false], 'shown by a condition': [true, false], 'off on screen': [false, true], 'off on paper': [true, true], 'unless all are off': [false, true], 'negated expression': [false, true] })
})

test('a form field on a hidden layer stays hidden when an area takes a part of it', async () => {
  const { bytes, pages } = await layered((doc, layers) => {
    const page = doc.getPage(2), field = doc.getForm().createTextField('Verdeckt')
    field.setText('Verdeckter Wert')
    field.addToPage(page, { x: 60, y: 140, width: 120, height: 30, borderWidth: 0, backgroundColor: rgb(1, 0, 0) })
    field.acroField.getWidgets()[0].dict.set(key('OC'), layers[0])
  })
  const red = async (file: Uint8Array) => { const { data } = await paint(file, 2); for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 60) return true; return false }
  expect(await red(bytes)).toBe(false)
  const run = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [{ ...secret, pageId: pages[2].id }] }, nodeEnv())
  expect(run.plans.map(plan => plan.kind)).toEqual(['precise'])
  const file = new Uint8Array(run.source.bytes)
  expect(await red(file)).toBe(false)
  // It is still on its layer: switched on, the part beside the area shows.
  const doc = await PDFDocument.load(file)
  doc.catalog.lookup(key('OCProperties'), PDFDict).lookup(key('D'), PDFDict).delete(key('OFF'))
  expect(await red(await doc.save())).toBe(true)
})

test('telling names under which pages, forms and drawings address their layers leave a redacted file', async () => {
  const { bytes, pages } = await layered((doc, layers) => {
    const page = doc.getPage(0), resources = page.node.lookup(key('Resources'), PDFDict)
    resources.lookup(key('Properties'), PDFDict).set(key('Mandant_Meier'), layers[0])
    resources.lookup(key('Properties'), PDFDict).set(key('Akte Süd'), layers[1])
    const inner = doc.context.register(doc.context.flateStream('/OC /Mandant_Meier BDC 0 1 0 rg 10 10 40 40 re f EMC', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: { Properties: { Mandant_Meier: layers[0] } } }))
    resources.set(key('XObject'), doc.context.obj({ Fm0: inner }))
    // The operator may be spread over two streams of the page.
    const streams = ['/Fm0 Do /OC /Mandant_Meier ', 'BDC 0 0 1 rg 60 10 40 40 re f EMC /OC /Akte#20S#FCd BDC 0 0 1 rg 110 10 40 40 re f EMC']
    page.node.set(key('Contents'), doc.context.obj([...page.node.Contents()!.asArray(), ...streams.map(text => doc.context.register(doc.context.flateStream(text)))]))
  })
  const run = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [{ ...secret, pageId: pages[2].id }] }, nodeEnv())
  const redacted = new Uint8Array(run.source.bytes), output = await composePages(bytes, [run.source], run.replacements, { secure: true })
  for (const file of [redacted, output]) {
    const all = await everything(file)
    expect(all).not.toMatch(/Mandant|Meier|Akte/)
    expect((await paint(file)).data).toEqual((await paint(bytes)).data)
  }
})

test('a stamp whose drawing says no kind is renamed like any other: it stays hidden and its telling name goes', async () => {
  const { bytes, pages } = await layered((doc, layers) => {
    const drawing = doc.context.register(doc.context.flateStream('/OC /Meier BDC 1 0 0 rg 0 0 60 30 re f EMC', { BBox: [0, 0, 60, 30], Resources: { Properties: { Meier: layers[0] } } }))
    doc.getPage(0).node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 20, 160, 50], F: 4, AP: { N: drawing } })))
  })
  const run = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [{ ...secret, pageId: pages[2].id }] }, nodeEnv())
  const file = new Uint8Array(run.source.bytes)
  expect((await paint(file)).data).toEqual((await paint(bytes)).data)
  expect(await everything(file)).not.toContain('Meier')
})

test('an account number or a name with a year is no neutral name; removed broken pages stop nothing', async () => {
  const { bytes, pages } = await layered((doc, layers) => {
    const page = doc.getPage(0), properties = page.node.lookup(key('Resources'), PDFDict).lookup(key('Properties'), PDFDict)
    properties.set(key('DE89370400440532013000'), layers[1])
    properties.set(key('Eva1987'), layers[1])
    const text = `/OC /DE89370400440532013000 BDC EMC /OC /Eva1987 BDC EMC`
    page.node.set(key('Contents'), doc.context.obj([...page.node.Contents()!.asArray(), doc.context.register(doc.context.flateStream(text))]))
    doc.getPage(1).node.set(key('Contents'), doc.context.register(doc.context.stream('kaputt', { Filter: 'FlateDecode' })))
  })
  const kept = [pages[0], pages[2]]
  const run = await prepareRedaction(bytes, { overlays: [], pages: kept, pageSources: [], redactions: [{ ...secret, pageId: pages[2].id }] }, nodeEnv())
  expect(await everything(new Uint8Array(run.source.bytes))).not.toMatch(/DE89|Eva/)
})

test('a long replacement text beside a telling name does not stop a secure export', async () => {
  const { bytes, pages } = await layered((doc, layers) => {
    const page = doc.getPage(0)
    page.node.lookup(key('Resources'), PDFDict).lookup(key('Properties'), PDFDict).set(key('Meier'), layers[1])
    const text = `/OC /Meier BDC EMC /Span <</ActualText (${'a'.repeat(5000)})>> BDC EMC`
    page.node.set(key('Contents'), doc.context.obj([...page.node.Contents()!.asArray(), doc.context.register(doc.context.flateStream(text))]))
  })
  expect(await everything(await composePages(bytes, [], pages, { secure: true }))).not.toContain('Meier')
})
