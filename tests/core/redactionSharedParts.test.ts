// What kept real authority forms (Kindergeldantrag, I-9, Wohnungsgeberbestätigung) from being
// redacted: symbol fonts without widths, fonts sharing one descendant, field appearances
// without /Subtype, empty fields with the same bytes, and a logo several pages draw.
import { describe, expect, test } from 'vitest'
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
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
  async function doc(font: StandardFonts, extra: Record<string, unknown> = {}, content = 'BT /S 20 Tf 20 100 Td (\\267 \\267) Tj /T 20 Tf (Rest) Tj ET') {
    const d = await PDFDocument.create(), page = d.addPage([300, 200]), text = await d.embedFont(StandardFonts.Helvetica)
    page.node.set(N('Resources'), d.context.obj({ Font: { S: d.context.register(d.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: font, ...extra } as never)), T: text.ref } }))
    page.node.set(N('Contents'), d.context.register(d.context.flateStream(bytesOf(content))))
    return save(d)
  }
  test('the bullet goes, the text behind it keeps its place', async () => {
    const bytes = await doc(StandardFonts.Symbol), areas = [rect(18, 95, 5, 25)]
    const { plans, output } = await run(bytes, areas)
    expect(plans).toEqual(['1:precise'])
    const at = async (b: Uint8Array) => { const view = await openView(b); try { return (await view.text(0)).find(f => f.text.includes('Rest'))!.quad[0].x } finally { await view.destroy() } }
    expect(await at(output)).toBeCloseTo(await at(bytes), 1)
  })
  test('only the bullets under the area go, not every one on the page', async () => {
    for (const font of [StandardFonts.Symbol, StandardFonts.ZapfDingbats]) {
      const bytes = await doc(font, {}, 'BT /S 20 Tf 20 150 Td (l) Tj 0 -100 Td (ll) Tj ET')
      const { plans, prepared, output } = await run(bytes, [rect(18, 145, 25, 25)])
      expect(plans).toEqual(['1:precise'])
      expect(prepared.plans[0]).toMatchObject({ removed: { glyphs: 1 } })
      expect((await words(output, 0)).replace(/\s/g, '').length).toBe(2)
    }
  })
  test('a subset of it that is not in the file is not measured and not described: image', async () => {
    const bytes = await doc(StandardFonts.Symbol, { BaseFont: 'ABCDEF+Symbol' })
    expect((await run(bytes, [rect(18, 95, 8, 25)])).plans).toEqual(['1:unknown-operator'])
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
  const LOGO = 'q 50 0 0 50 20 330 cm /X Do Q', /* A gradient of more than eight parts may be a drawing: the page becomes an image. */ FORCED = 'q /Sh sh Q', TEXT = (word: string) => `BT /F1 12 Tf 50 250 Td (${word}) Tj ET`
  async function doc(contents: string[], edit?: (d: PDFDocument, image: ReturnType<PDFDocument['context']['register']>) => void) {
    const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica)
    const mask = d.context.register(d.context.flateStream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
    const image = d.context.register(d.context.flateStream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, SMask: mask }))
    const form = d.context.register(d.context.flateStream(bytesOf('0 0 10 10 re f'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }))
    const shading = d.context.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 1, 0], Function: { FunctionType: 3, Domain: [0, 1], Functions: Array(9).fill({ FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 }), Bounds: [1, 2, 3, 4, 5, 6, 7, 8].map(n => n / 9), Encode: Array(9).fill([0, 1]).flat() } })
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
  test('the same image as an object of its own on the other page counts like the original', async () => {
    const twin = (d: PDFDocument, image: never) => {
      const first = d.context.lookup(image) as PDFRawStream, objects = d.getPage(1).node.Resources()!.lookup(N('XObject')) as PDFDict
      objects.set(N('X'), d.context.register(PDFRawStream.of(first.dict.clone(), first.contents)))
    }
    const bytes = await doc([`${LOGO} ${FORCED}`, CLIPPED], (d, image) => twin(d, image as never))
    const touched = await run(bytes, [beside, onLogo])
    expect(touched.plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
    expect(await logos(touched.output)).toBe(0)
    expect((await run(bytes, [beside])).plans).toEqual(['1:pattern-or-shading'])
  })
  test('another picture with the same mask of one colour stays where it is', async () => {
    const bytes = await doc([`${LOGO} ${FORCED}`, `${LOGO} ${TEXT('Bleibt')}`], (d, image) => {
      const first = d.context.lookup(image as never) as PDFRawStream, objects = d.getPage(1).node.Resources()!.lookup(N('XObject')) as PDFDict
      const mask = () => d.context.register(d.context.flateStream(new Uint8Array(64).fill(255), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
      const other = d.context.flateStream(pixels.map(v => 255 - v), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, SMask: mask() })
      first.dict.set(N('SMask'), mask()); objects.set(N('X'), d.context.register(other))
    })
    expect((await run(bytes, [beside, onLogo])).plans).toEqual(['1:pattern-or-shading'])
  })
  test('a page drawing the image next to the area by less than a point counts as touched', async () => {
    expect((await run(await doc([`${LOGO} ${FORCED}`, LOGO]), [beside, rect(70.5, 340, 20, 20)])).plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
  })
  test('a shared form is never proven: its page becomes an image too', async () => {
    const draw = 'q 1 0 0 1 20 20 cm /Fm Do Q'
    expect((await run(await doc([`${draw} ${FORCED}`, draw, TEXT('Dritte')]), [beside])).plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
  })
  test.each([[100, ['1:pattern-or-shading', '2:shared-object']], [300, ['1:pattern-or-shading']]])('an image also drawn by an annotation at %d: only one an area touches counts', async (at, expected) => {
    const bytes = await doc([`${LOGO} ${FORCED}`, LOGO], (d, image) => {
      const look = d.context.register(d.context.flateStream(bytesOf('q 9 0 0 9 0 0 cm /X Do Q'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], Resources: { XObject: { X: image } } }))
      d.getPage(0).node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [at, at, at + 9, at + 9], AP: { N: look } })))
    })
    expect((await run(bytes, [beside])).plans).toEqual(expected)
  })

  // Found by a fresh review: ways to an image that are not a plain Do of the page.
  const CLIPPED = `q 20 330 5 5 re W n ${LOGO} Q`
  const type3 = (d: PDFDocument, own?: object) => d.context.register(d.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0], FirstChar: 65, LastChar: 65, Widths: [1], Encoding: { Type: 'Encoding', Differences: [65, 'a'] },
    CharProcs: { a: d.context.register(d.context.flateStream(bytesOf('1 0 d0 /X Do'))) }, ...(own ? { Resources: own } : {}) } as never))
  const add = (d: PDFDocument, page: number, category: string, key: string, value: unknown) => { const r = d.getPage(page).node.Resources()!; const group = r.lookupMaybe(N(category), PDFDict) ?? d.context.obj({}); group.set(N(key), value as never); r.set(N(category), group) }
  const TILE = { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 1, 1], XStep: 1, YStep: 1, Matrix: [50, 0, 0, 50, 20, 330] }
  test.each<[string, string, (d: PDFDocument, image: never) => void]>([
    ['a Type3 glyph without resources', 'BT /T3 50 Tf 20 330 Td (A) Tj ET', d => add(d, 0, 'Font', 'T3', type3(d))],
    ['a pattern without resources', '/Pattern cs /P scn 20 330 50 50 re f', d => add(d, 0, 'Pattern', 'P', d.context.register(d.context.flateStream(bytesOf('/X Do'), TILE as never)))],
    ['a pattern with its own resources', '/Pattern cs /P scn 20 330 50 50 re f', (d, X) => { add(d, 0, 'Pattern', 'P', d.context.register(d.context.flateStream(bytesOf('/X Do'), { ...TILE, Resources: { XObject: { X } } } as never))); (d.getPage(0).node.Resources()!.lookup(N('XObject')) as PDFDict).delete(N('X')) }],
    ['a soft mask without resources', '/G gs', d => add(d, 0, 'ExtGState', 'G', d.context.obj({ SMask: { S: 'Luminosity', G: d.context.register(d.context.flateStream(bytesOf(LOGO), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], Group: { S: 'Transparency', CS: 'DeviceGray' } } as never)) } } as never))],
    ['two names before Do', '/Fm /X Do', () => undefined],
  ])('drawn on the image page through %s: the original leaves the file', async (_, content, edit) => {
    const bytes = await doc([`${content} ${FORCED}`, CLIPPED], (d, image) => edit(d, image as never))
    const { plans, output } = await run(bytes, [beside, onLogo])
    expect(plans.map(p => p.slice(0, 2))).toEqual(['1:', '2:'])
    expect(plans[1]).toBe('2:shared-object')
    expect(await logos(output)).toBe(0)
  })
  test.each<[string, (d: PDFDocument, image: never) => void]>([
    ['an appearance without /Subtype', (d, X) => d.getPage(1).node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [300, 300, 309, 309], AP: { N: d.context.register(d.context.flateStream(bytesOf('/X Do'), { BBox: [0, 0, 1, 1], Resources: { XObject: { X } } } as never)) } } as never)))],
    ['a Type3 font with its own resources', (d, X) => add(d, 1, 'Font', 'T3', type3(d, { XObject: { X } }))],
  ])('a kept page that draws it through %s becomes an image too', async (_, edit) => {
    const bytes = await doc([`${LOGO} ${FORCED}`, 'BT /T3 50 Tf 200 200 Td (A) Tj ET'.replace('/T3', _.includes('Type3') ? '/T3' : '/F1')], (d, image) => edit(d, image as never))
    const { plans, output } = await run(bytes, [beside, onLogo])
    expect(plans).toEqual(['1:pattern-or-shading', '2:shared-object'])
    expect(await logos(output)).toBe(0)
  })
  test('an appearance without /Subtype under the area goes, with every page that draws the same one', async () => {
    const bytes = await doc([FORCED, ''], d => {
      const look = d.context.register(d.context.flateStream(bytesOf('0 0 9 9 re f %GEHEIM'), { BBox: [0, 0, 9, 9] } as never))
      for (const [page, at] of [[0, 100], [1, 300]]) d.getPage(page).node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [at, at, at + 9, at + 9], AP: { N: look } } as never)))
    })
    expect((await run(bytes, [beside])).plans.map(p => p.slice(0, 2))).toEqual(['1:', '2:'])
  })
  test.each<[string, string, (d: PDFDocument) => void]>([
    ['an empty field appearance', '', d => { d.getPage(0).node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 109, 109], AP: { N: d.context.register(d.context.flateStream(bytesOf('/Document BMC EMC'), { Subtype: 'Form', BBox: [0, 0, 9, 9] } as never)) } } as never))) }],
    ['a Type3 font whose glyphs draw no object', 'BT /T3 9 Tf 20 200 Td (A) Tj ET', d => add(d, 0, 'Font', 'T3', d.context.register(d.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0], FirstChar: 65, LastChar: 65, Widths: [1], Encoding: { Type: 'Encoding', Differences: [65, 'G'] }, CharProcs: { G: d.context.register(d.context.flateStream(bytesOf('1 0 d0 0 0 1 1 re f'))) } } as never)))],
  ])('%s without resources does not take the logo along', async (_, content, edit) => {
    const bytes = await doc([`${LOGO} ${content} ${FORCED}`, LOGO], d => edit(d))
    expect((await run(bytes, [beside])).plans.map(p => p.slice(0, 2))).toEqual(['1:'])
  })
  test('entries a program left at a page (history, author, file paths, the logo) leave the file; the page stays as it is', async () => {
    const bytes = await doc([`${LOGO} ${FORCED}`, TEXT('Bleibt')], (d, image) => {
      const info = d.context.register(d.context.obj({ Author: PDFHexString.fromText('Geheim'), Logo: image }))
      d.getPage(1).node.set(N('QITE_pageid'), d.context.obj({ F: PDFHexString.fromText('C:/Akten/Geheim.pdf'), I: info }))
    })
    const { plans, output } = await run(bytes, [beside, onLogo])
    expect(plans.map(p => p.slice(0, 2))).toEqual(['1:'])
    expect(await logos(output)).toBe(0)
    expect(await words(output, 1)).toContain('Bleibt')
    expect((await PDFDocument.load(output)).context.enumerateIndirectObjects().some(([, o]) => /QITE|Author/.test(String(o)))).toBe(false)
  })
  test('a sibling widget on the image page does not travel along with the field', async () => {
    const bytes = await doc([FORCED, ''], d => {
      const look = (s: string) => d.context.register(d.context.stream(bytesOf(`%${s}`), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], Mark: PDFName.of(s) } as never))
      const field = d.context.obj({ FT: 'Btn' }) as PDFDict, ref = d.context.register(field)
      const kids = [['GEHEIM', 0, 100], ['OFFEN', 1, 300]].map(([mark, page, at]) => { const w = d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Widget', Parent: ref, Rect: [at, at, Number(at) + 9, Number(at) + 9], AP: { N: look(String(mark)) } } as never)); d.getPage(Number(page)).node.addAnnot(w); return w })
      field.set(N('Kids'), d.context.obj(kids));
      field.set(N('T'), PDFHexString.fromText('Feld'))
      d.catalog.set(N('AcroForm'), d.context.obj({ Fields: [ref] }))
    })
    const { output } = await run(bytes, [beside])
    const out = await PDFDocument.load(output), marks = out.context.enumerateIndirectObjects().flatMap(([, o]) => o instanceof PDFRawStream && o.dict.has(N('Mark')) ? [String(o.dict.get(N('Mark')))] : [])
    expect(marks).not.toContain('/GEHEIM')
  })
  test('a font called /A and a glyph called A stay on the page that is kept', async () => {
    const bytes = await doc([FORCED, 'BT /A 20 Tf 100 200 Td (AA) Tj ET'], d => add(d, 1, 'Font', 'A', d.context.register(d.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0], FirstChar: 65, LastChar: 65, Widths: [1], Encoding: { Type: 'Encoding', Differences: [65, 'A'] }, CharProcs: { A: d.context.register(d.context.flateStream(bytesOf('1 0 d0 0 0 1 1 re f'))) } } as never))))
    const { plans, output } = await run(bytes, [beside])
    expect(plans.map(p => p.slice(0, 2))).toEqual(['1:'])
    const font = (await PDFDocument.load(output)).getPage(1).node.Resources()!.lookup(N('Font'), PDFDict).lookup(N('A'), PDFDict)
    expect(font.lookup(N('CharProcs'), PDFDict).has(N('A'))).toBe(true)
  })
  test('fillable fields on a page that follows are named', async () => {
    const bytes = await doc([`${LOGO} ${FORCED}`, LOGO], d => { d.getForm().createTextField('Name').addToPage(d.getPage(1), { x: 50, y: 100, width: 100, height: 20 }) })
    const { prepared, state } = await run(bytes, [beside, onLogo])
    expect(prepared.withFields).toEqual([state.pages[1].id])
  })
  test('the worker step names every page that draws the object, and applies nothing', async () => {
    const bytes = await doc([`${LOGO} ${FORCED}`, LOGO, TEXT('Dritte'), LOGO]), pages = (await inspectPages(bytes, 'x.pdf')).map(p => ({ ...p, sourceId: 'original' }))
    const view = await openView(bytes, 40), image = await view.rasterize(0, []); await view.destroy()
    expect(await finishRedaction({ removed: bytes, pages, rasters: [{ pageIndex: 0, png: image.png }], areas: [onLogo], canaries: [], vanish: [] })).toEqual({ kind: 'shared', pageIndices: [1, 3] })
  })
})
