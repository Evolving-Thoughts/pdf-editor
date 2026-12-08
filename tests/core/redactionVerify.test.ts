import { describe, expect, test } from 'vitest'
import { PDFHexString, PDFName, PDFNumber } from 'pdf-lib'
import { deriveCanaries, verifyRedaction, type VerifyArea, type VerifyReport } from '../../src/core/redaction/verify'
import { maskPixels } from '../../src/core/pdf/rasterMask'
import { STATE_CASES } from '../../scripts/fixtures/redaction-fixtures.mjs'
import { addHelvetica, coverOnly, edited, fixture, fixtures, rasterOutput, withContent, xobjects } from './redactionVerifyFixture'

const kinds = (report: VerifyReport) => new Set(report.findings.map(f => f.kind))
const IDS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'R17', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R25', 'R26', 'R27', 'R29', 'R30', 'R31', 'R32', 'R33', 'R34', 'R35']
/**
 * What today's raster output leaves before fonts are cleaned (T26.2b): only font
 * findings, the shared font keeps a character that now appears nowhere.
 */
const RASTER_LEFTOVERS: Record<string, string[]> = {
  R22: ['font'], R23: ['font'], R29: ['font'], R30: ['font'], R31: ['font'], R32: ['font'], R33: ['font'], R35: ['font'],
}

test('every case of Teil A has a PDF fixture or is named as a state case of a later ticket', async () => {
  const all = await fixtures()
  expect(all.map(f => f.id)).toEqual(IDS)
  expect(STATE_CASES.map(c => c.id)).toEqual(['R28'])
  for (const f of all) {
    expect(f.areas.length, f.id).toBeGreaterThan(0)
    expect(f.unprotected.length, f.id).toBeGreaterThan(0)
  }
})

describe('unprotected (only covered) files are reported', () => {
  for (const id of IDS) test(id, async () => {
    const f = await fixture(id), report = await verifyRedaction(await coverOnly(f.bytes, f.areas), f.areas, f.canaries)
    expect(report.ok).toBe(false)
    expect(kinds(report)).toEqual(new Set(f.unprotected))
  })
})

/** Cases today's raster path refuses as a whole (nothing applied): a form shared with a retained page. */
const RASTER_REFUSES = new Set(['R11'])
test('R11: the raster path refuses a form shared with a retained page instead of writing anything', async () => {
  const f = await fixture('R11')
  await expect(rasterOutput(f.bytes, f.areas)).rejects.toThrow(/Gemeinsam genutzte/)
})
describe("today's raster output passes the check", () => {
  for (const id of IDS.filter(id => !RASTER_REFUSES.has(id))) test(id, async () => {
    const f = await fixture(id), report = await verifyRedaction(await rasterOutput(f.bytes, f.areas), f.areas, f.canaries)
    expect(kinds(report)).toEqual(new Set(RASTER_LEFTOVERS[id] ?? []))
    expect(report.ok).toBe(!RASTER_LEFTOVERS[id])
    expect(report.inspected.images).toBeGreaterThan(0)
  })
})

describe('a residue deliberately left in the raster output is reported', () => {
  const r1 = async () => { const f = await fixture('R1'); return { f, out: await rasterOutput(f.bytes, f.areas) } }
  const inArea = (a: VerifyArea) => ({ x: a.x + a.width / 2, y: a.y + a.height / 2 })
  test('one unpainted pixel in the page image', async () => {
    const f = await fixture('R1'), report = await verifyRedaction(await rasterOutput(f.bytes, f.areas, { leak: true }), f.areas, f.canaries)
    expect(report.findings).toEqual([expect.objectContaining({ kind: 'image', reason: 'pixels', pixels: 1 })])
  })
  test('one visible glyph, an invisible (Tr 3) glyph and a zero-size glyph', async () => {
    const { f, out } = await r1(), p = inArea(f.areas[0])
    for (const text of [`BT /Hv 12 Tf ${p.x} ${p.y} Td (x) Tj ET`, `BT 3 Tr /Hv 12 Tf ${p.x} ${p.y} Td (x) Tj ET`, `BT /Hv 0 Tf ${p.x} ${p.y} Td (x) Tj ET`]) {
      const report = await verifyRedaction(await withContent(out, 0, text, addHelvetica), f.areas, f.canaries)
      expect(report.findings.map(x => x.kind), text).toEqual(['glyph'])
    }
  })
  test('a glyph just outside the area is not a finding', async () => {
    const { f, out } = await r1(), a = f.areas[0]
    const report = await verifyRedaction(await withContent(out, 0, `BT /Hv 12 Tf ${a.x + a.width + 0.5} ${a.y + 3} Td (x) Tj ET`, addHelvetica), f.areas, f.canaries)
    expect(report.ok).toBe(true)
    expect(report.inspected.glyphs).toBe(1)
  })
  test('" (spacing and next line) is read: a glyph it shows in the area is a glyph finding, one outside is none (T26.2 fix)', async () => {
    const { f, out } = await r1(), a = f.areas[0]
    const at = (x: number, y: number) => `BT /Hv 12 Tf 14 TL ${x} ${y + 14} Td 1 0.5 (x) " ET`
    const inside = await verifyRedaction(await withContent(out, 0, at(a.x + a.width / 2, a.y + 3), addHelvetica), f.areas, f.canaries)
    expect(inside.findings.map(x => x.kind)).toEqual(['glyph'])
    const outside = await verifyRedaction(await withContent(out, 0, at(a.x + a.width + 0.5, a.y + 3), addHelvetica), f.areas, f.canaries)
    expect(outside.ok).toBe(true)
    expect(outside.inspected.glyphs).toBe(1)
  })
  test('a clipping path in the area is a path finding; one around the area is none (T26.3 fix)', async () => {
    const { f, out } = await r1(), a = f.areas[0], p = inArea(a)
    const inside = await verifyRedaction(await withContent(out, 0, `q ${p.x - 1} ${p.y - 1} m ${p.x + 1} ${p.y + 1} l ${p.x + 1} ${p.y - 1} l h W n Q`), f.areas, f.canaries)
    expect(inside.findings.map(x => x.kind)).toEqual(['path'])
    const around = await verifyRedaction(await withContent(out, 0, `q ${a.x - 5} ${a.y - 5} ${a.width + 10} ${a.height + 10} re W n Q`), f.areas, f.canaries)
    expect(around.ok).toBe(true)
  })
  test('a form inherits the text state where it is drawn: Tc set outside moves its glyph into the area (T26.3 fix)', async () => {
    const { f, out } = await r1(), a = f.areas[0]
    // Without the inherited 40 Tc the second "x" stands left of the area; with it, inside.
    const x = a.x - 52
    const report = await verifyRedaction(await withContent(out, 0, `BT 40 Tc ET q /Fx Do Q`, async (doc, resources) => {
      await addHelvetica(doc, resources)
      xobjects(doc, resources).set(PDFName.of('Fx'), doc.context.register(doc.context.flateStream(`BT /Hv 12 Tf ${x} ${a.y + 3} Td (xx) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842], Resources: resources.clone() })))
    }), f.areas, f.canaries)
    expect(report.findings.map(x => x.kind)).toEqual(['glyph'])
  })
  test('a glyph inside a nested form XObject and in an annotation appearance drawn outside its box', async () => {
    const { f, out } = await r1(), p = inArea(f.areas[0])
    const nested = await withContent(out, 0, 'q /Outer Do Q', async (doc, resources) => {
      const font = (await doc.embedFont('Helvetica')).ref
      const inner = doc.context.register(doc.context.flateStream(`BT /F 12 Tf ${p.x} ${p.y} Td (x) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { Font: { F: font } } }))
      const outer = doc.context.register(doc.context.flateStream('/Inner Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: { Inner: inner } } }))
      xobjects(doc, resources).set(PDFName.of('Outer'), outer)
    })
    expect((await verifyRedaction(nested, f.areas, f.canaries)).findings).toEqual([expect.objectContaining({ kind: 'glyph' })])
    const annotated = await edited(out, async doc => {
      const font = (await doc.embedFont('Helvetica')).ref
      const ap = doc.context.register(doc.context.flateStream(`BT /F 12 Tf ${p.x - 10} ${p.y - 10} Td (x) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], Resources: { Font: { F: font } } }))
      doc.getPage(0).node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [10, 10, 20, 20], AP: { N: ap } })))
    })
    expect((await verifyRedaction(annotated, f.areas, f.canaries)).findings).toEqual([expect.objectContaining({ kind: 'glyph' })])
  })
  test('a Type3 glyph whose procedure paints beyond its advance into the area (R7)', async () => {
    const f = await fixture('R7'), beyond: VerifyArea = { pageIndex: 0, x: 125, y: 602, width: 12, height: 8, fill: 'black' }
    const report = await verifyRedaction(f.bytes, [beyond], { texts: [] })
    expect(report.findings.map(x => x.kind === 'glyph' && x.code)).toEqual([65, 66])
  })
  test('an annotation whose box lies in the area', async () => {
    const { f, out } = await r1(), a = f.areas[0]
    const annotated = await edited(out, doc => { doc.getPage(0).node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [a.x + 1, a.y + 1, a.x + 5, a.y + 5] }))) })
    expect((await verifyRedaction(annotated, f.areas, f.canaries)).findings).toEqual([expect.objectContaining({ kind: 'annotation', subtype: 'Link' })])
  })
  test('path pieces: a line end, a curve bulging in, a filled rectangle inside; not the fill itself or a line beside', async () => {
    const { f, out } = await r1(), a = f.areas[0], right = a.x + a.width, mid = a.y + a.height / 2
    const check = async (content: string) => (await verifyRedaction(await withContent(out, 0, content), f.areas, f.canaries)).findings.map(x => x.kind)
    expect(await check(`${right + 20} ${mid} m ${right - 1} ${mid} l S`)).toEqual(['path'])
    expect(await check(`${right + 5} ${a.y - 20} m ${right - 30} ${a.y - 5} ${right - 30} ${a.y + a.height + 5} ${right + 5} ${a.y + a.height + 20} c S`)).toEqual(['path'])
    expect(await check(`${a.x + 2} ${a.y + 2} 3 3 re f`)).toEqual(['path'])
    expect(await check(`0 g ${a.x} ${a.y} ${a.width} ${a.height} re f`)).toEqual([])
    // A fill is judged by its outline: one enclosing the area (page or cell background) is not content under it.
    expect(await check(`0.9 g ${a.x - 10} ${a.y - 10} ${a.width + 20} ${a.height + 20} re f`)).toEqual([])
    expect(await check(`5 w ${a.x - 30} ${a.y + a.height + 3} m ${right + 30} ${a.y + a.height + 3} l S`)).toEqual([])
  })
  test('shading, pattern fill and an inline image in the area', async () => {
    const { f, out } = await r1(), a = f.areas[0]
    const shaded = await withContent(out, 0, `q ${a.x} ${a.y} 10 10 re W n /S sh Q`, (doc, resources) => {
      resources.set(PDFName.of('Shading'), doc.context.obj({ S: { ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 } } }))
    })
    // The clip rectangle reaches into the area too: since T26.3 a clipping path is geometry the verifier reports.
    expect(kinds(await verifyRedaction(shaded, f.areas, f.canaries))).toEqual(new Set(['shading', 'path']))
    const clippedAway = await withContent(out, 0, `q 0 0 10 10 re W n /S sh Q`, (doc, resources) => {
      resources.set(PDFName.of('Shading'), doc.context.obj({ S: { ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 } } }))
    })
    expect((await verifyRedaction(clippedAway, f.areas, f.canaries)).ok).toBe(true)
    const patterned = await withContent(out, 0, `/Pattern cs /P scn ${a.x - 50} ${a.y - 50} ${a.width + 100} ${a.height + 100} re f`, (doc, resources) => {
      resources.set(PDFName.of('Pattern'), doc.context.obj({ P: { PatternType: 2, Shading: { ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 1, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 } } } }))
    })
    expect(kinds(await verifyRedaction(patterned, f.areas, f.canaries))).toEqual(new Set(['pattern']))
    const inline = new Uint8Array([...Buffer.from(`q 4 0 0 4 ${a.x + 1} ${a.y + 1} cm BI /W 1 /H 1 /CS /G /BPC 8 ID `, 'latin1'), 0, ...Buffer.from(' EI Q', 'latin1')])
    expect(kinds(await verifyRedaction(await withContent(out, 0, inline), f.areas, f.canaries))).toEqual(new Set(['inline-image']))
  })
  test('image checks: soft mask with a shape, stencil mask, undecodable filter', async () => {
    const { f, out } = await r1(), a = f.areas[0]
    const draw = (extra: (doc: import('pdf-lib').PDFDocument) => Record<string, unknown>, data: Uint8Array) => withContent(out, 0, `q ${a.width} 0 0 ${a.height} ${a.x} ${a.y} cm /I Do Q`, (doc, resources) => {
      xobjects(doc, resources).set(PDFName.of('I'), doc.context.register(doc.context.flateStream(data, { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 1, BitsPerComponent: 8, ...extra(doc) })))
    })
    const black = new Uint8Array(12)
    expect((await verifyRedaction(await draw(() => ({ ColorSpace: 'DeviceRGB' }), black), f.areas, f.canaries)).ok).toBe(true)
    const shaped = await draw(doc => ({ ColorSpace: 'DeviceRGB', SMask: doc.context.register(doc.context.flateStream(Uint8Array.of(255, 0, 255, 0), { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 1, BitsPerComponent: 8, ColorSpace: 'DeviceGray' })) }), black)
    expect((await verifyRedaction(shaped, f.areas, f.canaries)).findings).toEqual([expect.objectContaining({ kind: 'image', reason: 'mask' })])
    const stencil = await withContent(out, 0, `q 0 g ${a.width} 0 0 ${a.height} ${a.x} ${a.y} cm /I Do Q`, (doc, resources) => {
      xobjects(doc, resources).set(PDFName.of('I'), doc.context.register(doc.context.flateStream(Uint8Array.of(0b10100000), { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 1, ImageMask: true })))
    })
    expect((await verifyRedaction(stencil, f.areas, f.canaries)).findings).toEqual([expect.objectContaining({ kind: 'image', reason: 'mask' })])
    const jpx = await withContent(out, 0, `q ${a.width} 0 0 ${a.height} ${a.x} ${a.y} cm /I Do Q`, (doc, resources) => {
      xobjects(doc, resources).set(PDFName.of('I'), doc.context.register(doc.context.stream(Uint8Array.of(1, 2, 3), { Type: 'XObject', Subtype: 'Image', Width: 4, Height: 1, Filter: 'JPXDecode' })))
    })
    expect((await verifyRedaction(jpx, f.areas, f.canaries)).findings).toEqual([expect.objectContaining({ kind: 'image', reason: 'undecodable' })])
  })
  test('canaries: in the info dictionary, an outline title (UTF-16), XMP, split TJ strings, ActualText and raw codes', async () => {
    const { f, out } = await r1()
    const one = async (bytes: Uint8Array, canaries = f.canaries) => (await verifyRedaction(bytes, f.areas, canaries)).findings.map(x => x.kind)
    expect(await one(await edited(out, doc => doc.setSubject('Hier steht Mustermann')))).toEqual(['canary'])
    expect(await one(await edited(out, doc => {
      const outlines = doc.context.nextRef(), item = doc.context.register(doc.context.obj({ Title: PDFHexString.fromText('Kapitel Mustermann'), Parent: outlines }))
      doc.context.assign(outlines, doc.context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 })); doc.catalog.set(PDFName.of('Outlines'), outlines)
    }))).toEqual(['canary'])
    expect(await one(await edited(out, doc => { doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.flateStream('<x:xmpmeta><dc:title>Mustermann</dc:title></x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' }))) }))).toEqual(['canary'])
    expect(await one(await withContent(out, 0, 'BT /Hv 12 Tf 10 10 Td [(Muster) -250 (mann)] TJ ET', addHelvetica))).toEqual(['canary'])
    expect(await one(await withContent(out, 0, `/Span <</ActualText ${PDFHexString.fromText('Mustermann').toString()}>> BDC EMC`))).toEqual(['canary'])
    expect(await one(await withContent(out, 0, 'BT /Hv 12 Tf 10 10 Td <00410042004300440045> Tj ET', addHelvetica), { texts: [], codes: [Uint8Array.of(0, 0x42, 0, 0x43, 0, 0x44)] })).toEqual(['canary'])
    expect(await one(await edited(out, doc => doc.setKeywords(['3704', 'DE89370400440532013000'])), { texts: ['DE89 3704 0044 0532 0130 00'], codes: [] })).toEqual(['canary'])
  })
  test('an embedded page thumbnail', async () => {
    const { f, out } = await r1()
    const thumbed = await edited(out, doc => { doc.getPage(0).node.set(PDFName.of('Thumb'), doc.context.register(doc.context.stream(new Uint8Array(4), { Width: 2, Height: 2, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))) })
    expect((await verifyRedaction(thumbed, f.areas, f.canaries)).findings).toEqual([expect.objectContaining({ kind: 'thumbnail', pageIndex: 0 })])
  })
  test('an area on a page the file does not have fails closed', async () => {
    const { f, out } = await r1()
    const report = await verifyRedaction(out, [{ ...f.areas[0], pageIndex: 7 }], f.canaries)
    expect(report.findings).toEqual([expect.objectContaining({ kind: 'unreadable' })])
  })
  test('an unsupported stream filter fails closed', async () => {
    const { f, out } = await r1()
    const odd = await edited(out, doc => { doc.context.register(doc.context.stream(new Uint8Array(4), { Filter: 'Crypt' })) })
    expect(kinds(await verifyRedaction(odd, f.areas, f.canaries))).toEqual(new Set(['unreadable']))
  })
})

describe('font check', () => {
  test('TrueType: the outline of a character used nowhere else (R22) is reported with its glyph id', async () => {
    const f = await fixture('R22'), report = await verifyRedaction(await rasterOutput(f.bytes, f.areas), f.areas, f.canaries)
    const outline = report.findings.filter(x => x.kind === 'font' && x.problem === 'outline')
    expect(outline).toHaveLength(1)
    expect(report.findings.some(x => x.kind === 'font' && x.problem === 'to-unicode')).toBe(true)
  })
  test('Type3: an unused CharProc and its Differences name are reported (R30)', async () => {
    const f = await fixture('R30'), report = await verifyRedaction(await rasterOutput(f.bytes, f.areas), f.areas, f.canaries)
    expect(report.findings.filter(x => x.kind === 'font').map(x => x.kind === 'font' && [x.problem, x.glyph])).toEqual(expect.arrayContaining([['outline', 'seven'], ['differences', 'seven']]))
  })
  test('CharSet, CIDSet and Differences entries of unused characters are reported (R32)', async () => {
    const f = await fixture('R32'), report = await verifyRedaction(await rasterOutput(f.bytes, f.areas), f.areas, f.canaries)
    const problems = new Set(report.findings.flatMap(x => x.kind === 'font' ? [x.problem] : []))
    expect(problems).toEqual(new Set(['outline', 'glyph-name', 'subr', 'to-unicode', 'charset', 'cidset', 'differences', 'width']))
  })
  test('CFF, CIDFontType0C, Type1, simple TrueType and OpenType outlines are checked (R23, R29, R35)', async () => {
    for (const id of ['R23', 'R29', 'R35']) {
      const f = await fixture(id), report = await verifyRedaction(await rasterOutput(f.bytes, f.areas), f.areas, f.canaries)
      expect(report.findings.every(x => x.kind === 'font'), id).toBe(true)
      expect(report.findings.some(x => x.kind === 'font' && x.problem === 'outline'), id).toBe(true)
    }
  })
  test('a damaged TrueType program and a CFF2 font fail closed (R34)', async () => {
    const f = await fixture('R34'), report = await verifyRedaction(f.bytes, [], f.canaries)
    // The /Widths of codes the file never shows are findings of their own (T26.4b); the programs must fail closed.
    expect(report.findings.map(x => x.kind === 'font' && x.problem).filter(p => p !== 'width').sort()).toEqual(['unreadable', 'unsupported'])
  })
  test('fonts that show only used characters pass, also when a form field appearance uses them (R33 untouched)', async () => {
    const f = await fixture('R33'), report = await verifyRedaction(f.bytes, [], { texts: [] })
    expect(report.ok).toBe(true)
  })
})

describe('areas follow the page display (rotation, crop box, user unit)', () => {
  test('rotated page: the area finds the word only through the right mapping (R4)', async () => {
    const f = await fixture('R4'), page2 = f.areas[1]
    const mirrored: VerifyArea = { ...page2, x: 842 - page2.x - page2.width }
    expect(kinds(await verifyRedaction(f.bytes, [page2], { texts: [] }))).toEqual(new Set(['glyph']))
    expect((await verifyRedaction(f.bytes, [mirrored], { texts: [] })).ok).toBe(true)
  })
  test('crop box origin and UserUnit 2', async () => {
    const f = await fixture('R1'), word = f.areas[0]
    const shifted = await edited(f.bytes, doc => {
      const page = doc.getPage(0)
      page.setCropBox(50, 100, 500, 700)
      page.node.set(PDFName.of('UserUnit'), PDFNumber.of(2))
    })
    const area: VerifyArea = { ...word, x: (word.x - 50) * 2, y: (word.y - 100) * 2, width: word.width * 2, height: word.height * 2 }
    expect(kinds(await verifyRedaction(shifted, [area], { texts: [] }))).toEqual(new Set(['glyph']))
    expect((await verifyRedaction(shifted, [{ ...area, y: area.y + 60 }], { texts: [] })).ok).toBe(true)
  })
})

test('canaries: at least three characters, number groups also without spaces', () => {
  expect(deriveCanaries(['  Mustermann ', 'ab', 'DE89 3704 0044', 'Erika  Muster'])).toEqual(['Mustermann', 'DE89 3704 0044', 'DE8937040044', 'Erika Muster'])
})

test('mask pixels round outward, as rasterizePage paints them', () => {
  expect(maskPixels({ x: 10.2, y: 20.2, width: 5, height: 5 }, { width: 100, height: 200 }, { width: 1000, height: 2000 })).toEqual({ left: 102, top: 1748, width: 50, height: 50 })
  expect(maskPixels({ x: 0, y: 0, width: 100, height: 200 }, { width: 100, height: 200 }, { width: 7, height: 9 })).toEqual({ left: 0, top: 0, width: 7, height: 9 })
})

test('the verifier is framework- and DOM-free so it can run in the export worker', async () => {
  const { readdirSync, readFileSync } = await import('node:fs')
  for (const file of readdirSync('src/core/redaction')) {
    const text = readFileSync(`src/core/redaction/${file}`, 'utf8')
    expect(text, file).not.toMatch(/\b(document|window|HTMLCanvasElement|OffscreenCanvas|react)\b/)
  }
})
