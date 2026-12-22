// What kept real authority forms (Kindergeldantrag, I-9, Wohnungsgeberbestätigung) from being
// redacted: symbol fonts without widths, fonts sharing one descendant, field appearances
// without /Subtype, empty fields with the same bytes, and a logo several pages draw.
import { describe, expect, test } from 'vitest'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import { cleanFonts } from '../../src/core/redaction/fontClean'
import { removeUnderAreas } from '../../src/core/redaction/remove'
import { verifyRedaction, type VerifyArea } from '../../src/core/redaction/verify'
import { decodeStream } from '../../src/core/redaction/streams'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { finishRedaction } from '../../src/core/pdf/redactionPipeline'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { applyRedactionResult } from '../../src/core/redactions'
import { minimalTrueType, MINIMAL_GLYPHS } from '../../scripts/fixtures/minimal-fonts.mjs'
import { nodeEnv, openView } from './redactionEnv'

const N = PDFName.of
const bytesOf = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0))
const save = async (doc: PDFDocument) => new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
const rect = (x: number, y: number, width: number, height: number, pageIndex = 0): VerifyArea => ({ pageIndex, x, y, width, height, fill: 'black' })
async function run(bytes: Uint8Array, areas: VerifyArea[]) {
  const pages = await inspectPages(bytes, 'x.pdf')
  const state = { pages, pageSources: [], overlays: [], redactions: areas.map((a, n) => ({ id: `r${n}`, pageId: pages[a.pageIndex].id, x: a.x, y: a.y, width: a.width, height: a.height, fill: a.fill })) }
  const prepared = await prepareRedaction(bytes, state, nodeEnv(40))
  return { state, prepared, output: new Uint8Array(prepared.source.bytes), plans: prepared.plans.map(p => `${pages.findIndex(q => q.id === p.pageId) + 1}:${p.kind === 'raster' ? p.reason : 'precise'}`) }
}
const words = async (bytes: Uint8Array, page: number) => { const view = await openView(bytes); try { return (await view.text(page)).map(f => f.text).join(' ') } finally { await view.destroy() } }

describe('a symbol font without widths has its own metrics', () => {
  async function doc(font: StandardFonts, extra: Record<string, unknown> = {}) {
    const d = await PDFDocument.create(), page = d.addPage([300, 200]), text = await d.embedFont(StandardFonts.Helvetica)
    page.node.set(N('Resources'), d.context.obj({ Font: { S: d.context.register(d.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: font, ...extra } as never)), T: text.ref } }))
    page.node.set(N('Contents'), d.context.register(d.context.flateStream(bytesOf('BT /S 20 Tf 20 100 Td (\\267 \\267) Tj /T 20 Tf (Rest) Tj ET'))))
    return save(d)
  }
  test('the bullet goes, the text behind it keeps its place', async () => {
    const bytes = await doc(StandardFonts.Symbol), areas = [rect(18, 95, 5, 25)]
    const { plans, output } = await run(bytes, areas)
    expect(plans).toEqual(['1:precise'])
    const at = async (b: Uint8Array) => { const view = await openView(b); try { return (await view.text(0)).find(f => f.text.includes('Rest'))!.quad[0].x } finally { await view.destroy() } }
    expect(await at(output)).toBeCloseTo(await at(bytes), 1)
  })
  test('another base encoding on it is not measured: image', async () => {
    expect((await run(await doc(StandardFonts.Symbol, { Encoding: 'WinAnsiEncoding' }), [rect(18, 95, 5, 25)])).plans).toEqual(['1:unknown-operator'])
  })
})

test('fonts sharing a descendant each keep only their own characters', async () => {
  const doc = await PDFDocument.create(), bits = new Uint8Array(2).fill(255)
  const hex = (gids: number[]) => gids.map(v => v.toString(16).padStart(4, '0')).join('')
  const descriptor = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Shared', Flags: 4, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80,
    FontFile2: doc.context.register(doc.context.flateStream(minimalTrueType())), CIDSet: doc.context.register(doc.context.flateStream(bits)) }))
  const kid = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'Shared', CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 } as never, FontDescriptor: descriptor, DW: 500, W: [1, MINIMAL_GLYPHS.slice(1).map((g: { width: number }) => g.width)], CIDToGIDMap: 'Identity' }))
  const map = doc.context.register(doc.context.flateStream('/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 3 beginbfchar <0002> <0041> <0003> <0042> <0004> <0043> endbfchar endcmap end end'))
  const font = () => doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'Shared', Encoding: 'Identity-H', DescendantFonts: [kid], ToUnicode: map }))
  const page = doc.addPage([300, 200])
  page.node.set(N('Resources'), doc.context.obj({ Font: { A: font(), B: font() } }))
  page.node.set(N('Contents'), doc.context.register(doc.context.flateStream(`BT /A 40 Tf 20 80 Td <${hex([2])}> Tj /B 40 Tf <${hex([3])}> Tj ET`)))
  const cleaned = (await cleanFonts(await save(doc))).bytes
  expect((await verifyRedaction(cleaned, [], { texts: [] })).findings).toEqual([])
  const after = await PDFDocument.load(cleaned), fonts = after.getPage(0).node.Resources()!.lookup(N('Font'), PDFDict)
  const listed = ['A', 'B'].map(key => String((fonts.lookup(N(key), PDFDict).lookup(N('DescendantFonts')) as never as { lookup(i: number): PDFDict }).lookup(0).lookup(N('W'))).replace(/\s+/g, ' '))
  expect(listed[0]).toMatch(/2 \[/); expect(listed[0]).not.toMatch(/3 \[/)
  expect(listed[1]).toMatch(/3 \[/); expect(listed[1]).not.toMatch(/2 \[/)
})

describe('field appearances', () => {
  async function form(edit: (doc: PDFDocument, streams: PDFRawStream[]) => void) {
    const doc = await PDFDocument.create(), page = doc.addPage([400, 400]), fields = doc.getForm()
    for (const [name, y] of [['oben', 300], ['unten', 200]] as const) { const field = fields.createTextField(name); field.addToPage(page, { x: 50, y, width: 200, height: 20, borderWidth: 0 }) }
    fields.updateFieldAppearances()
    const streams = page.node.Annots()!.asArray().map(ref => doc.context.lookup(ref, PDFDict).lookup(N('AP'), PDFDict).lookup(N('N')) as PDFRawStream)
    edit(doc, streams)
    return save(doc)
  }
  const replace = (doc: PDFDocument, stream: PDFRawStream, text: string) => {
    const fresh = doc.context.flateStream(bytesOf(text))
    for (const [key, value] of stream.dict.entries()) if (!['Length', 'Filter'].includes(key.decodeText())) fresh.dict.set(key, value)
    doc.context.assign(doc.context.getObjectRef(stream)!, fresh)
  }
  test('one without /Subtype is still a form: redacted precisely', async () => {
    const bytes = await form((doc, streams) => { for (const s of streams) s.dict.delete(N('Subtype')); replace(doc, streams[0], '1 0 0 rg 0 0 200 20 re f') })
    const areas = [rect(60, 295, 40, 30)], { plans, output } = await run(bytes, areas)
    expect(plans).toEqual(['1:precise'])
    expect((await verifyRedaction(output, areas, { texts: [] })).findings).toEqual([])
  })
  const EMPTY = '/Tx BMC q 1 1 198 18 re W n Q EMC'
  test('an empty field with the same bytes elsewhere is no leftover of the redacted one', async () => {
    const bytes = await form((doc, streams) => streams.forEach(s => replace(doc, s, EMPTY)))
    const { plans, output } = await run(bytes, [rect(60, 295, 40, 30)])
    expect(plans).toEqual(['1:precise'])
    expect((await verifyRedaction(output, [rect(60, 295, 40, 30)], { texts: [] })).findings).toEqual([])
  })
  test('counter-test: the same bytes with something painted under the area are still refused', async () => {
    const bytes = await form((doc, streams) => streams.forEach(s => replace(doc, s, '/Tx BMC q 1 1 198 18 re W n 0 0 m 200 20 l S Q EMC')))
    await expect(run(bytes, [rect(60, 295, 40, 30)])).rejects.toThrow()
    expect((await removeUnderAreas(bytes, [rect(60, 295, 40, 30)])).vanish.length).toBe(1)
  })
  test('counter-test: a clip of more than one rectangle counts as content', async () => {
    const bytes = await form((doc, streams) => streams.forEach(s => replace(doc, s, 'q 0 0 60 20 re 80 0 60 20 re W n Q')))
    expect((await removeUnderAreas(bytes, [rect(60, 295, 40, 30)])).vanish.length).toBe(1)
  })
})

describe('a logo several pages draw, when one of them becomes an image', () => {
  const pixels = Uint8Array.from({ length: 64 }, (_, i) => 20 + i * 3)
  const LOGO = 'q 50 0 0 50 20 330 cm /X Do Q', FORCED = 'q 100 100 20 20 re W n /Sh sh Q', TEXT = (word: string) => `BT /F1 12 Tf 50 250 Td (${word}) Tj ET`
  async function doc(contents: string[], edit?: (d: PDFDocument, image: ReturnType<PDFDocument['context']['register']>) => void) {
    const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica)
    const mask = d.context.register(d.context.flateStream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
    const image = d.context.register(d.context.flateStream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, SMask: mask }))
    const form = d.context.register(d.context.flateStream(bytesOf('0 0 10 10 re f'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }))
    const shading = d.context.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 } })
    for (const content of contents) {
      const page = d.addPage([400, 400])
      page.node.set(N('Resources'), d.context.obj({ Font: { F1: font.ref }, XObject: { X: image, Fm: form }, Shading: { Sh: shading } }))
      page.node.set(N('Contents'), d.context.register(d.context.flateStream(bytesOf(content))))
    }
    edit?.(d, image)
    return save(d)
  }
  const logos = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(N('Width'))?.toString() === '8' && decodeStream(o).bytes.every((v, i) => v === pixels[i])).length
  const beside = rect(95, 95, 30, 30), onLogo = rect(40, 340, 20, 20)

  test('the area does not touch it: only that page becomes an image, the other keeps text and logo', async () => {
    const { plans, output, prepared, state } = await run(await doc([`${LOGO} ${FORCED}`, `${LOGO} ${TEXT('Bleibt')}`]), [beside])
    expect(plans).toEqual(['1:pattern-or-shading'])
    expect(await words(output, 1)).toContain('Bleibt')
    expect(await logos(output)).toBe(2)
    expect(applyRedactionResult(state as never, prepared)).toBeTruthy()
  })
  test('the area touches it: the other page becomes an image too, is named, and the original is gone', async () => {
    const { plans, output, prepared } = await run(await doc([`${LOGO} ${FORCED}`, `${LOGO} ${TEXT('Zweite')}`, TEXT('Dritte')]), [beside, onLogo])
    expect(plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
    expect(await logos(output)).toBe(0)
    expect(await words(output, 2)).toContain('Dritte')
    // Nothing is blacked out there: it does not count as redacted.
    expect(prepared.replacements.map(p => !!p.redacted)).toEqual([true, false, false])
  })
  test('a page drawing the image next to the area by less than a point counts as touched', async () => {
    expect((await run(await doc([`${LOGO} ${FORCED}`, LOGO]), [beside, rect(70.5, 340, 20, 20)])).plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
  })
  test('a shared form is never proven: its page becomes an image too', async () => {
    const draw = 'q 1 0 0 1 20 20 cm /Fm Do Q'
    expect((await run(await doc([`${draw} ${FORCED}`, draw, TEXT('Dritte')]), [beside])).plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
  })
  test('an image the page also reaches through an annotation is not proven', async () => {
    const bytes = await doc([`${LOGO} ${FORCED}`, LOGO], (d, image) => {
      const look = d.context.register(d.context.flateStream(bytesOf('q 9 0 0 9 0 0 cm /X Do Q'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], Resources: { XObject: { X: image } } }))
      d.getPage(0).node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [300, 300, 309, 309], AP: { N: look } })))
    })
    expect((await run(bytes, [beside])).plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
  })
  test('the worker step names every page that draws the object, and applies nothing', async () => {
    const bytes = await doc([`${LOGO} ${FORCED}`, LOGO, TEXT('Dritte'), LOGO]), pages = (await inspectPages(bytes, 'x.pdf')).map(p => ({ ...p, sourceId: 'original' }))
    const view = await openView(bytes, 40), image = await view.rasterize(0, []); await view.destroy()
    expect(await finishRedaction({ removed: bytes, pages, rasters: [{ pageIndex: 0, png: image.png }], areas: [onLogo], canaries: [], vanish: [] })).toEqual({ kind: 'shared', pageIndices: [1, 3] })
  })
})
