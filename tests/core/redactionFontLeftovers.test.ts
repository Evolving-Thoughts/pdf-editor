// T26.4b: what an emptied glyph may still say about itself. A CID-keyed CFF gives
// emptied glyphs neutral CIDs, CIDToGIDMap entries of characters nobody shows
// point at glyph 0, the CFF String INDEX keeps no name of an emptied glyph, and
// widths of characters nobody shows are zero (or MissingWidth): /Widths, /W, hmtx.
// Every check of the verifier gets a counter-test.
import { describe, expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'
import { cleanFonts } from '../../src/core/redaction/fontClean'
import { readCff, writeCff } from '../../src/core/redaction/fontCleanCff'
import { readSfnt, writeSfnt } from '../../src/core/redaction/fontCleanSfnt'
import { decodeStream } from '../../src/core/redaction/streams'
import { verifyRedaction, type VerifyFinding } from '../../src/core/redaction/verify'
import { minimalCff, minimalTrueType, MINIMAL_GLYPHS } from '../../scripts/fixtures/minimal-fonts.mjs'
import { fixture } from './redactionVerifyFixture'
import { descriptorOf, differentPixels, editFont, fontsByName, inkPixels, pipeline, programOf, renderPages, setProgram, withProbe } from './redactionFontCleanHelpers'

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })
const save = async (doc: PDFDocument) => new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
const fontFindings = async (bytes: Uint8Array) => (await verifyRedaction(bytes, [], { texts: [] })).findings.filter((f): f is Extract<VerifyFinding, { kind: 'font' }> => f.kind === 'font')
const expectFinding = async (bytes: Uint8Array, problem: string, glyph?: string | number) => {
  const found = await fontFindings(bytes)
  expect(found.map(f => f.problem)).toContain(problem)
  if (glyph !== undefined) expect(found.filter(f => f.problem === problem).map(f => f.glyph)).toContain(glyph)
}
const hex = (values: number[]) => values.map(v => v.toString(16).padStart(4, '0')).join('')
const page = (doc: PDFDocument, font: PDFDict | ReturnType<PDFDocument['context']['register']>, show: string) => {
  const p = doc.addPage([300, 200])
  p.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F: font } }))
  p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(`BT /F 40 Tf 20 80 Td ${show} Tj ET`)))
}
const DESCRIPTOR = { Type: 'FontDescriptor', Flags: 4, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80 }
const WIDTHS = MINIMAL_GLYPHS.slice(1).map(g => g.width)

/** Type0 with a CID-keyed CFF whose CIDs are glyph index + 100; shows the given glyph indices. */
async function cidCffDoc(gids: number[], { orphans = [] as string[] } = {}) {
  const doc = await PDFDocument.create()
  const file = doc.context.register(doc.context.flateStream(minimalCff({ cid: true, name: 'OffsetCID', cidBase: 100, orphans }), { Subtype: 'CIDFontType0C' }))
  const descriptor = doc.context.register(doc.context.obj({ ...DESCRIPTOR, FontName: 'OffsetCID', FontFile3: file }))
  const kid = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'OffsetCID', CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 } as never, FontDescriptor: descriptor, DW: 500, W: [101, WIDTHS] }))
  page(doc, doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'OffsetCID', Encoding: 'Identity-H', DescendantFonts: [kid] })), `<${hex(gids.map(g => g + 100))}>`)
  return save(doc)
}
/** Type0 with the minimal TrueType (CIDFontType2) and a CIDToGIDMap: CID = glyph index + 200. */
async function cidTrueTypeDoc(gids: number[]) {
  const doc = await PDFDocument.create(), count = 9
  const map = new Uint8Array(2 * (200 + count))
  for (let g = 1; g < count; g++) { map[2 * (200 + g)] = 0; map[2 * (200 + g) + 1] = g }
  const file = doc.context.register(doc.context.flateStream(minimalTrueType()))
  const descriptor = doc.context.register(doc.context.obj({ ...DESCRIPTOR, FontName: 'OffsetTT', FontFile2: file }))
  const kid = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'OffsetTT', CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 } as never, FontDescriptor: descriptor, DW: 500, W: [201, WIDTHS], CIDToGIDMap: doc.context.register(doc.context.flateStream(map)) }))
  page(doc, doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'OffsetTT', Encoding: 'Identity-H', DescendantFonts: [kid] })), `<${hex(gids.map(g => g + 200))}>`)
  return save(doc)
}
/** A simple Type1C font; `names` renames glyphs (custom strings), `orphans` adds unused strings, `differences` reaches a code by name. */
async function cffDoc(text: string, { names = {} as Record<string, string>, orphans = [] as string[], differences, missingWidth }: { names?: Record<string, string>; orphans?: string[]; differences?: (number | string)[]; missingWidth?: number } = {}) {
  const doc = await PDFDocument.create()
  const file = doc.context.register(doc.context.flateStream(minimalCff({ names, orphans }), { Subtype: 'Type1C' }))
  const descriptor = doc.context.register(doc.context.obj({ ...DESCRIPTOR, Flags: 32, FontName: 'Named', FontFile3: file, ...(missingWidth !== undefined ? { MissingWidth: missingWidth } : {}) }))
  const widths = Array.from({ length: 37 }, (_, i) => ({ 32: 250, 49: 500, 55: 500, 65: 600, 66: 600, 67: 600 })[i + 32] ?? 0)
  const encoding = differences ? { Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: differences } : 'WinAnsiEncoding'
  page(doc, doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Named', FirstChar: 32, LastChar: 68, Widths: widths, Encoding: encoding as never, FontDescriptor: descriptor })), `(${text})`)
  return save(doc)
}
const kidOf = (font: PDFDict) => font.context.lookup((font.lookup(PDFName.of('DescendantFonts'), PDFArray)).get(0)) as PDFDict
const numbersOf = (array: PDFArray) => array.asArray().map(v => (array.context.lookup(v) as PDFNumber).asNumber())
async function pixelEqual(before: Uint8Array, after: Uint8Array) {
  const [a, b] = await Promise.all([renderPages(before), renderPages(after)])
  a.forEach((pixels, i) => expect(differentPixels(pixels, b[i]), `Seite ${i + 1}`).toBe(0))
  expect(inkPixels(b[0])).toBeGreaterThan(100)
}

describe('CID-keyed CFF: emptied glyphs get neutral CIDs (finding 2)', () => {
  test('CID ≠ GID: kept glyphs keep their CIDs, emptied ones count on from the highest kept or shown CID, in glyph order', async () => {
    const bytes = await cidCffDoc([4, 5]), cleaned = (await cleanFonts(bytes)).bytes
    const cff = readCff(programOf(fontsByName(await load(cleaned)).get('OffsetCID')!).bytes)
    expect(cff.charset).toEqual([0, 106, 107, 108, 104, 105, 109])
    expect(await fontFindings(cleaned)).toEqual([])
    await pixelEqual(bytes, cleaned)
  })
  test('a shown CID the font lacks is skipped, so it never reaches an emptied glyph', async () => {
    const bytes = await cidCffDoc([4, 40]), cleaned = (await cleanFonts(bytes)).bytes
    expect(readCff(programOf(fontsByName(await load(cleaned)).get('OffsetCID')!).bytes).charset).toEqual([0, 141, 142, 143, 104, 144, 145])
    expect(await fontFindings(cleaned)).toEqual([])
  })
  test('the verifier finds an emptied glyph that kept its CID (cid)', async () => {
    const bytes = await cidCffDoc([4, 5]), cleaned = (await cleanFonts(bytes)).bytes
    await expectFinding(await editFont(cleaned, bytes, 'OffsetCID', (font, original, doc) => {
      const cff = readCff(programOf(font).bytes); cff.charset = readCff(programOf(original).bytes).charset; setProgram(doc, font, writeCff(cff))
    }), 'cid', 101)
  })
  test('CIDToGIDMap: CIDs nobody shows point at glyph 0; the verifier finds a left entry (cid)', async () => {
    const bytes = await cidTrueTypeDoc([4, 5]), cleaned = (await cleanFonts(bytes)).bytes
    const kid = kidOf(fontsByName(await load(cleaned)).get('OffsetTT')!)
    const map = decodeStream(kid.lookup(PDFName.of('CIDToGIDMap'), PDFRawStream)).bytes
    const entries = Array.from({ length: map.length / 2 }, (_, cid) => (map[2 * cid] << 8) | map[2 * cid + 1])
    expect(entries.flatMap((gid, cid) => gid ? [[cid, gid]] : [])).toEqual([[204, 4], [205, 5]])
    expect(await fontFindings(cleaned)).toEqual([])
    await pixelEqual(bytes, cleaned)
    await expectFinding(await editFont(cleaned, bytes, 'OffsetTT', (font, original, doc) => {
      kidOf(font).set(PDFName.of('CIDToGIDMap'), doc.context.register(doc.context.flateStream(decodeStream(kidOf(original).lookup(PDFName.of('CIDToGIDMap'), PDFRawStream)).bytes)))
    }), 'cid', 201)
  })
})

describe('CFF String INDEX keeps no name of an emptied glyph (finding 3)', () => {
  test('an emptied glyph with its own name and an unused string lose their text; SIDs stay', async () => {
    const bytes = await cffDoc('AB', { names: { seven: 'uni0141' }, orphans: ['Geheimname'] }), cleaned = (await cleanFonts(bytes)).bytes
    const cff = readCff(programOf(fontsByName(await load(cleaned)).get('Named')!).bytes)
    expect(cff.strings.map(s => String.fromCharCode(...s))).toEqual(['', ''])
    expect(await fontFindings(cleaned)).toEqual([])
    await pixelEqual(bytes, cleaned)
  })
  test('a kept glyph with its own name keeps it, and the font draws it as before', async () => {
    const bytes = await cffDoc('7AB', { names: { seven: 'uni0141' }, orphans: ['Geheimname'], differences: [55, 'uni0141'] }), cleaned = (await cleanFonts(bytes)).bytes
    const cff = readCff(programOf(fontsByName(await load(cleaned)).get('Named')!).bytes)
    expect(cff.strings.map(s => String.fromCharCode(...s))).toEqual(['uni0141', ''])
    expect(cff.charset[3]).toBe(391)
    expect(await fontFindings(cleaned)).toEqual([])
    await pixelEqual(bytes, cleaned)
  })
  test('CID-keyed: registry, ordering and font name stay, an unused string goes', async () => {
    const bytes = await cidCffDoc([4, 5], { orphans: ['Geheimname'] }), cleaned = (await cleanFonts(bytes)).bytes
    const cff = readCff(programOf(fontsByName(await load(cleaned)).get('OffsetCID')!).bytes)
    expect(cff.strings.map(s => String.fromCharCode(...s))).toEqual(['Adobe', 'Identity', 'OffsetCID', ''])
    expect(await fontFindings(cleaned)).toEqual([])
  })
  test('the verifier finds a left string (string), for simple and CID-keyed CFF', async () => {
    const simple = await cffDoc('AB', { names: { seven: 'uni0141' }, orphans: ['Geheimname'] }), simpleClean = (await cleanFonts(simple)).bytes
    const back = (bytes: Uint8Array, reference: Uint8Array, font: string) => editFont(bytes, reference, font, (f, original, doc) => {
      const cff = readCff(programOf(f).bytes); cff.strings = readCff(programOf(original).bytes).strings; setProgram(doc, f, writeCff(cff))
    })
    await expectFinding(await back(simpleClean, simple, 'Named'), 'string', 'uni0141')
    const cid = await cidCffDoc([4, 5], { orphans: ['Geheimname'] })
    await expectFinding(await back((await cleanFonts(cid)).bytes, cid, 'OffsetCID'), 'string', 'Geheimname')
  })
})

describe('widths of characters nobody shows are zeroed (finding 4)', () => {
  test('simple font: /Widths of codes nobody shows become MissingWidth (0 without it); shown codes keep theirs', async () => {
    for (const missingWidth of [undefined, 300]) {
      const bytes = await cffDoc('AB', { missingWidth }), cleaned = (await cleanFonts(bytes)).bytes
      const widths = numbersOf(fontsByName(await load(cleaned)).get('Named')!.lookup(PDFName.of('Widths'), PDFArray))
      expect(widths.flatMap((w, i) => w !== (missingWidth ?? 0) ? [[i + 32, w]] : [])).toEqual([[65, 600], [66, 600]])
      expect(await fontFindings(cleaned)).toEqual([])
      await pixelEqual(bytes, cleaned)
    }
  })
  test('simple font: a left width is found (width), MissingWidth and 0 are not', async () => {
    const bytes = await cffDoc('AB', { missingWidth: 300 }), cleaned = (await cleanFonts(bytes)).bytes
    const setWidth = (code: number, value: number) => editFont(cleaned, bytes, 'Named', (font, _, doc) => {
      const widths = numbersOf(font.lookup(PDFName.of('Widths'), PDFArray)); widths[code - 32] = value; font.set(PDFName.of('Widths'), doc.context.obj(widths))
    })
    await expectFinding(await setWidth(55, 500), 'width', 55)
    expect(await fontFindings(await setWidth(55, 0))).toEqual([])
  })
  test('Type3 (R30): widths of codes nobody shows are 0', async () => {
    const f = await fixture('R30'), { cleaned, composed } = await pipeline(f)
    const font = [...fontsByName(await load(cleaned.bytes)).values()][0]
    const widths = numbersOf(font.lookup(PDFName.of('Widths'), PDFArray))
    expect(widths[55 - 32]).toBe(0)
    expect(widths[65 - 32]).toBe(500)
    await expectFinding(await editFont(cleaned.bytes, composed, [...fontsByName(await load(cleaned.bytes)).keys()][0], (font, original) => font.set(PDFName.of('Widths'), original.lookup(PDFName.of('Widths'))!)), 'width', 55)
  })
  test('CID font: /W lists only shown CIDs; a left entry is found (width)', async () => {
    const bytes = await cidCffDoc([4, 5]), cleaned = (await cleanFonts(bytes)).bytes
    const w = kidOf(fontsByName(await load(cleaned)).get('OffsetCID')!).lookup(PDFName.of('W'), PDFArray)
    expect(w.asArray().map(v => { const o = w.context.lookup(v); return o instanceof PDFArray ? numbersOf(o) : (o as PDFNumber).asNumber() })).toEqual([104, [600, 600]])
    await pixelEqual(bytes, cleaned)
    await expectFinding(await editFont(cleaned, bytes, 'OffsetCID', (font, original, doc) => kidOf(font).set(PDFName.of('W'), doc.context.obj([101, WIDTHS]))), 'width', 101)
    expect(kidOf(fontsByName(await load(bytes)).get('OffsetCID')!).has(PDFName.of('W'))).toBe(true)
  })
  test('CID font: the width of CID 0 (.notdef) stays and is no finding', async () => {
    const doc = await load(await cidCffDoc([4, 5]))
    kidOf(fontsByName(doc).get('OffsetCID')!).set(PDFName.of('W'), doc.context.obj([0, [500], 101, WIDTHS]))
    const bytes = await save(doc), cleaned = (await cleanFonts(bytes)).bytes
    const w = kidOf(fontsByName(await load(cleaned)).get('OffsetCID')!).lookup(PDFName.of('W'), PDFArray)
    expect(w.asArray().map(v => { const o = w.context.lookup(v); return o instanceof PDFArray ? numbersOf(o) : (o as PDFNumber).asNumber() })).toEqual([0, [500], 104, [600, 600]])
    expect(await fontFindings(cleaned)).toEqual([])
  })
  test('CID font: W2 (vertical metrics) keeps only shown CIDs too', async () => {
    const doc = await load(await cidCffDoc([4, 5]))
    kidOf(fontsByName(doc).get('OffsetCID')!).set(PDFName.of('W2'), doc.context.obj([101, [-1000, 250, 880], 103, 106, -1000, 300, 880]))
    const bytes = await save(doc), cleaned = (await cleanFonts(bytes)).bytes
    const w2 = kidOf(fontsByName(await load(cleaned)).get('OffsetCID')!).lookup(PDFName.of('W2'), PDFArray)
    expect(w2.asArray().map(v => { const o = w2.context.lookup(v); return o instanceof PDFArray ? numbersOf(o) : (o as PDFNumber).asNumber() })).toEqual([104, [-1000, 300, 880, -1000, 300, 880]])
    expect(await fontFindings(cleaned)).toEqual([])
    await expectFinding(await editFont(cleaned, bytes, 'OffsetCID', (font, original, doc) => kidOf(font).set(PDFName.of('W2'), doc.context.obj([101, [-1000, 250, 880]]))), 'width', 101)
  })
  test('sfnt (R35): hmtx advance of emptied glyphs is 0, kept ones keep theirs; a left advance is found (width)', async () => {
    const f = await fixture('R35'), { cleaned, composed } = await pipeline(f)
    for (const name of ['MinimalTT', 'MinimalOTF']) {
      const sfnt = readSfnt(programOf(fontsByName(await load(cleaned.bytes)).get(name)!).bytes)
      const hhea = sfnt.tables.get('hhea')!, hmtx = sfnt.tables.get('hmtx')!, n = (hhea[34] << 8) | hhea[35]
      const advance = (g: number) => { const i = Math.min(g, n - 1); return (hmtx[4 * i] << 8) | hmtx[4 * i + 1] }
      expect(advance(3), `${name} seven`).toBe(0)
      expect(advance(4), `${name} A`).toBe(600)
      await expectFinding(await editFont(cleaned.bytes, composed, name, (font, original, doc) => {
        const s = readSfnt(programOf(font).bytes), o = readSfnt(programOf(original).bytes)
        s.tables.set('hmtx', o.tables.get('hmtx')!); s.tables.set('hhea', o.tables.get('hhea')!); setProgram(doc, font, writeSfnt(s.version, s.tables))
      }), 'width', 3)
    }
  })
  test('zeroed widths leave a kept glyph drawn as before', async () => {
    const bytes = await cffDoc('AB'), cleaned = (await cleanFonts(bytes)).bytes
    const ink = async (b: Uint8Array, code: string) => inkPixels((await renderPages(await withProbe(b, 'Named', code), 1)).at(-1)!)
    expect(await ink(cleaned, '41')).toBe(await ink(bytes, '41'))
    expect(descriptorOf(fontsByName(await load(cleaned)).get('Named')!).has(PDFName.of('FontFile3'))).toBe(true)
  })
})
