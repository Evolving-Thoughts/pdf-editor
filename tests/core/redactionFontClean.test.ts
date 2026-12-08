// T26.2b: fonts are cleaned document-wide after removal and after every image fallback.
// A character that the output shows nowhere loses its outline, its name and every
// mapping to it; kept characters render pixel-equal; a font that cannot be cleaned
// fails the whole run (no partial success). Every check of the verifier gets a
// counter-test with a deliberately left glyph per format.
import { describe, expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString } from 'pdf-lib'
import { cleanFonts, FontCleanError } from '../../src/core/redaction/fontClean'
import { cleanSfntProgram, readSfnt, writeSfnt } from '../../src/core/redaction/fontCleanSfnt'
import { cleanCffProgram, readCff, writeCff } from '../../src/core/redaction/fontCleanCff'
import { cleanType1Program, readType1, writeType1 } from '../../src/core/redaction/fontCleanType1'
import { verifyRedaction, type VerifyFinding } from '../../src/core/redaction/verify'
import { readCMapStream } from '../../src/core/redaction/fonts'
import { minimalCff, minimalTrueType, minimalType1 } from '../../scripts/fixtures/minimal-fonts.mjs'
import { fixture, fixtures, rasterOutput } from './redactionVerifyFixture'
import { charSetOf, descriptorOf, differentPixels, editFont, fontsByName, inkPixels, minimalDoc, pipeline, programOf, renderPages, setProgram, withProbe } from './redactionFontCleanHelpers'

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })
const fontFindings = (findings: readonly VerifyFinding[]) => findings.filter((f): f is Extract<VerifyFinding, { kind: 'font' }> => f.kind === 'font')
const verifyAll = async (bytes: Uint8Array) => (await verifyRedaction(bytes, [], { texts: [] })).findings

/** The font cases of Teil A (R22, R23, R29–R33) and R35 (simple TrueType, OpenType-CFF). */
const FONT_CASES = ['R22', 'R23', 'R29', 'R30', 'R31', 'R32', 'R33', 'R35']

describe('after removal and image fallback, the cleaned output passes the verifier', () => {
  for (const id of FONT_CASES) test(id, async () => {
    const f = await fixture(id), { cleaned, composed } = await pipeline(f)
    expect(fontFindings((await verifyRedaction(composed, f.areas, f.canaries)).findings).length, 'vor dem Säubern').toBeGreaterThan(0)
    expect((await verifyRedaction(cleaned.bytes, f.areas, f.canaries)).findings).toEqual([])
  })
})

describe('cleaning changes no pixel of what is shown (all pages, before/after cleaning)', () => {
  for (const id of FONT_CASES) test(id, async () => {
    const f = await fixture(id), { cleaned, composed } = await pipeline(f)
    const [before, after] = await Promise.all([renderPages(composed), renderPages(cleaned.bytes)])
    expect(after.length).toBe(before.length)
    before.forEach((pixels, page) => expect(differentPixels(pixels, after[page]), `Seite ${page + 1}`).toBe(0))
  })
})

describe('an emptied character draws nothing any more, a kept one still does', () => {
  const probes: [string, string, string, string][] = [
    // case, font, emptied code, kept code (hex as shown)
    ['R22', 'NotoSans-Regular', '7', '1'], ['R23', 'MinimalCFF', '37', '31'], ['R23', 'MinimalCID', '0003', '0002'],
    ['R29', 'MinimalType1', '37', '31'], ['R30', 'obj', '37', '31'], ['R31', 'NotoSans-Regular', '7', '1'],
    ['R35', 'MinimalTT', '37', '42'], ['R35', 'MinimalOTF', '37', '31'],
  ]
  for (const [id, font, emptied, kept] of probes) test(`${id} ${font}`, async () => {
    const f = await fixture(id), { cleaned, composed } = await pipeline(f)
    const doc = await load(composed), name = font === 'obj' ? [...fontsByName(doc).keys()].find(k => k.startsWith('obj'))! : font
    // Noto subsets: find the code of the character through the ToUnicode of the uncleaned file.
    const codeOf = (char: string) => {
      if (!font.startsWith('Noto')) return char
      const map = readCMapStream(fontsByName(doc).get(name)!.lookup(PDFName.of('ToUnicode')))!
      return [...map.unicode].find(([, text]) => text === char)![0].toString(16).padStart(4, '0')
    }
    const probe = async (bytes: Uint8Array, hex: string) => (await renderPages(await withProbe(bytes, name, hex), 1)).at(-1)!
    const ink = async (bytes: Uint8Array, hex: string) => inkPixels(await probe(bytes, hex))
    expect(await ink(composed, codeOf(emptied))).toBeGreaterThan(100)
    // Gone means no ink, or for simple fonts exactly what a code the font never had draws (its .notdef box).
    const gone = await probe(cleaned.bytes, codeOf(emptied))
    if (inkPixels(gone) > 0) expect(differentPixels(gone, await probe(cleaned.bytes, 'FE')), 'wie ein fehlendes Zeichen').toBe(0)
    expect(await ink(cleaned.bytes, codeOf(kept))).toBe(await ink(composed, codeOf(kept)))
  })
})

describe("after every image fallback the shared fonts are cleaned too (today's raster output of every case)", () => {
  const refused = new Set(['R11', 'R34'])
  test.each(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R12', 'R13', 'R14', 'R15', 'R16', 'R17', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R25', 'R26', 'R27', 'R29', 'R30', 'R31', 'R32', 'R33', 'R35'].filter(id => !refused.has(id)))('%s', async id => {
    const f = await fixture(id), cleaned = await cleanFonts(await rasterOutput(f.bytes, f.areas))
    expect((await verifyRedaction(cleaned.bytes, f.areas, f.canaries)).findings).toEqual([])
  })
  test('every fixture is covered', async () => {
    expect((await fixtures()).length).toBe(34)
  })
})

describe('what is emptied, per format', () => {
  test('TrueType subset (R22): only the 7 is emptied, its ToUnicode entry is gone', async () => {
    const f = await fixture('R22'), { cleaned } = await pipeline(f)
    expect(cleaned.fonts).toEqual([expect.objectContaining({ font: expect.stringContaining('NotoSans'), format: 'TrueType', emptied: 1 })])
    const font = fontsByName(await load(cleaned.bytes)).get('NotoSans-Regular')!
    expect([...readCMapStream(font.lookup(PDFName.of('ToUnicode')))!.unicode.values()].join('')).not.toContain('7')
  })
  test('simple TrueType (R35): a composite takes its component with it; cmap and post no longer name the 7', async () => {
    const f = await fixture('R35'), { cleaned } = await pipeline(f)
    const sfnt = readSfnt(programOf(fontsByName(await load(cleaned.bytes)).get('MinimalTT')!).bytes)
    const glyf = sfnt.tables.get('glyf')!, loca = new DataView(sfnt.tables.get('loca')!.buffer, sfnt.tables.get('loca')!.byteOffset)
    const length = (gid: number) => loca.getUint32(4 * gid + 4) - loca.getUint32(4 * gid)
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(length).map(n => n > 0)).toEqual([true, false, true, false, true, true, true, false, true])
    expect(glyf.length).toBeLessThan(readSfnt(minimalTrueType()).tables.get('glyf')!.length)
    expect(cleaned.fonts.find(x => x.font === 'MinimalTT')).toMatchObject({ format: 'TrueType', emptied: 2 })
  })
  test('CFF and CIDFontType0C (R23): charstring endchar, the local subroutine only the 7 used is emptied, the shared global one stays', async () => {
    const f = await fixture('R23'), { cleaned } = await pipeline(f), doc = await load(cleaned.bytes)
    for (const name of ['MinimalCFF', 'MinimalCID']) {
      const cff = readCff(programOf(fontsByName(doc).get(name)!).bytes)
      expect(Array.from(cff.charstrings[3])).toEqual([14])
      expect(Array.from(cff.privates[0].subrs[0])).toEqual([11])
      expect(Array.from(cff.gsubrs[0])).not.toEqual([11])
      if (name === 'MinimalCFF') expect(cff.charset[3]).toBe(0)
    }
  })
  test('Type1 (R29): decrypted, the 7 and its subroutine removed, re-encrypted; Length1/2/3 match', async () => {
    const f = await fixture('R29'), { cleaned } = await pipeline(f)
    const { stream, bytes } = programOf(fontsByName(await load(cleaned.bytes)).get('MinimalType1')!)
    const lengths = ['Length1', 'Length2', 'Length3'].map(k => Number(stream.dict.lookup(PDFName.of(k))!.toString()))
    expect(lengths.reduce((a, b) => a + b)).toBe(bytes.length)
    const font = readType1(bytes, { length1: lengths[0], length2: lengths[1], length3: lengths[2] })
    expect([...font.charStrings.keys()].sort()).toEqual(['.notdef', 'A', 'B', 'C', 'one', 'space'])
    expect(Array.from(font.subrs[0])).toEqual([11])
  })
  test('Type3 (R30): the CharProc of the 7 is gone, Differences say .notdef', async () => {
    const f = await fixture('R30'), { cleaned } = await pipeline(f)
    const font = [...fontsByName(await load(cleaned.bytes)).values()][0]
    expect(font.lookup(PDFName.of('CharProcs'), PDFDict).keys().map(k => k.decodeText()).sort()).toEqual(['A', 'B', 'C', 'one', 'space'])
    expect(font.lookup(PDFName.of('Encoding'), PDFDict).lookup(PDFName.of('Differences'), PDFArray).toString()).toMatch(/55 \/\.notdef/)
  })
  test('CharSet, CIDSet and Differences (R32) keep only shown characters', async () => {
    const f = await fixture('R32'), { cleaned } = await pipeline(f), doc = await load(cleaned.bytes)
    expect(charSetOf(fontsByName(doc).get('MinimalCFF')!)).toBe('/A/B/C/one/space')
    const cidSet = descriptorOf(fontsByName(doc).get('NotoSans-Regular')!).lookup(PDFName.of('CIDSet'), PDFRawStream)
    expect(cidSet).toBeInstanceOf(PDFRawStream)
  })
  test('R33: a character still shown by the field appearance stays, the redacted 9 is emptied', async () => {
    const f = await fixture('R33'), { cleaned } = await pipeline(f)
    expect(cleaned.fonts.find(x => x.font.includes('NotoSans'))).toMatchObject({ emptied: 1 })
  })
})

describe('program cleaners', () => {
  test('CFF seac: a kept accented glyph keeps base and accent', () => {
    const cff = readCff(cleanCffProgram(minimalCff({ seac: true }), new Set([7])).bytes)
    const drawn = cff.charstrings.map(cs => cs.length > 1)
    expect(drawn).toEqual([true, false, true, false, true, false, false, true]) // .notdef, one (accent), A (base), D
  })
  test('Type1 seac: a kept accented glyph keeps base and accent', () => {
    const program = minimalType1({ seac: true }), lengths = { length1: program.length1, length2: program.length2, length3: program.length3 }
    const out = cleanType1Program(program.bytes, lengths, new Set(['D']))
    expect([...readType1(out.bytes, out).charStrings.keys()].sort()).toEqual(['.notdef', 'A', 'D', 'one'])
  })
  test("CFF with its own encoding: emptied glyphs lose their code (code 0), kept ones keep theirs", () => {
    const cff = readCff(cleanCffProgram(minimalCff({ encoding: true }), new Set([4]), new Set([65])).bytes)
    expect(cff.encoding?.codes.slice(1)).toEqual([0, 0, 0, 65, 0, 0])
  })
  test('Type1 with its own encoding: entries of removed glyphs are dropped from it', () => {
    const program = minimalType1({ customEncoding: true }), lengths = { length1: program.length1, length2: program.length2, length3: program.length3 }
    const out = cleanType1Program(program.bytes, lengths, new Set(['A']))
    const clear = readType1(out.bytes, out).clear
    expect(clear).toContain('dup 65 /A put')
    expect(clear).not.toMatch(/\/seven|\/one|\/space/)
  })
  test('TrueType: a used composite keeps its component, an unused component is emptied', () => {
    const out = cleanSfntProgram(minimalTrueType(), new Set([5]))
    expect(out.emptied.sort()).toEqual([1, 2, 3, 4, 6, 7])
  })
  test('TrueType with cut-off side bearings (Word subsets): cleaned, missing bearings read as 0', () => {
    const sfnt = readSfnt(minimalTrueType()), tables = new Map(sfnt.tables), hhea = Uint8Array.from(tables.get('hhea')!)
    new DataView(hhea.buffer).setUint16(34, 2)
    tables.set('hhea', hhea); tables.set('hmtx', tables.get('hmtx')!.slice(0, 8))
    const out = readSfnt(cleanSfntProgram(writeSfnt(sfnt.version, tables), new Set([5])).bytes)
    const count = new DataView(out.tables.get('maxp')!.buffer, out.tables.get('maxp')!.byteOffset).getUint16(4)
    const long = new DataView(out.tables.get('hhea')!.buffer, out.tables.get('hhea')!.byteOffset).getUint16(34)
    expect(out.tables.get('hmtx')!.length).toBe(4 * long + 2 * (count - long))
  })
  test('a charstring with arithmetic operators is not guessed at: unsupported', () => {
    const cff = readCff(minimalCff())
    cff.charstrings[4] = Uint8Array.of(139, 139, 12, 10, 14) // 0 0 add endchar
    expect(() => cleanCffProgram(writeCff(cff), new Set([4]))).toThrow()
  })
})

describe('usage is collected over the whole output document', () => {
  async function shared(place: 'form' | 'type3' | 'annotation' | 'dr') {
    const base = await minimalDoc('Type1C', 'AB')
    const doc = await load(base), page = doc.getPage(0), font = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).get(PDFName.of('F'))!
    if (place === 'form') {
      const form = doc.context.register(doc.context.flateStream('BT /G 20 Tf 0 0 Td (7) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40], Resources: { Font: { G: font } } }))
      page.node.Resources()!.set(PDFName.of('XObject'), doc.context.obj({ X: form }))
      page.node.addContentStream(doc.context.register(doc.context.flateStream('q 1 0 0 1 20 20 cm /X Do Q')))
    } else if (place === 'type3') {
      const proc = doc.context.register(doc.context.flateStream('500 0 d0 BT /G 1 Tf (7) Tj ET'))
      const t3 = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 600, 700], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: { x: proc }, Encoding: { Type: 'Encoding', Differences: [120, 'x'] }, FirstChar: 120, LastChar: 120, Widths: [500], Resources: { Font: { G: font } } }))
      page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).set(PDFName.of('T'), t3)
      page.node.addContentStream(doc.context.register(doc.context.flateStream('BT /T 20 Tf 200 20 Td (x) Tj ET')))
    } else if (place === 'annotation') {
      const ap = doc.context.register(doc.context.flateStream('BT /G 20 Tf 0 5 Td (7) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 40, 30], Resources: { Font: { G: font } } }))
      page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [200, 20, 240, 50], AP: { N: ap } })]))
    } else {
      doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [], DR: { Font: { G: font } }, DA: PDFString.of('/G 0 Tf 0 g') }))
    }
    return new Uint8Array(await doc.save({ useObjectStreams: false }))
  }
  for (const place of ['form', 'type3', 'annotation'] as const) test(`a character shown only in ${place === 'form' ? 'a form XObject' : place === 'type3' ? 'a Type3 glyph procedure' : 'an annotation appearance'} is kept`, async () => {
    const bytes = await shared(place), cleaned = await cleanFonts(bytes)
    expect(await verifyAll(cleaned.bytes)).toEqual([])
    const [before, after] = await Promise.all([renderPages(bytes), renderPages(cleaned.bytes)])
    expect(differentPixels(before[0], after[0])).toBe(0)
    expect(cleaned.fonts.find(x => x.font === 'Minimal')).toMatchObject({ emptied: 3 }) // space, one, C
  })
  test('a font only in the form defaults (DR/DA) shows nothing: every glyph is emptied, the font stays resolvable', async () => {
    const bytes = await minimalDoc('Type1C', 'AB')
    const doc = await load(bytes), font = doc.getPage(0).node.Resources()!.lookup(PDFName.of('Font'), PDFDict).get(PDFName.of('F'))!
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [], DR: { Font: { G: font } }, DA: PDFString.of('/G 0 Tf 0 g') }))
    doc.removePage(0); doc.addPage([100, 100])
    const cleaned = await cleanFonts(new Uint8Array(await doc.save({ useObjectStreams: false })))
    expect(await verifyAll(cleaned.bytes)).toEqual([])
    expect(cleaned.fonts.find(x => x.font === 'Minimal')).toMatchObject({ emptied: 6 })
    const out = await load(cleaned.bytes)
    expect(out.catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict).has(PDFName.of('G'))).toBe(true)
  })
})

describe('a font that cannot be cleaned fails the whole run (no partial success)', () => {
  test('R34: a damaged TrueType program and a CFF2 font are named with their pages', async () => {
    const f = await fixture('R34')
    const error = await cleanFonts(f.bytes).then(() => undefined, e => e)
    expect(error).toBeInstanceOf(FontCleanError)
    expect((error as FontCleanError).failures.map(x => [x.font, x.reason, x.pageIndices])).toEqual([['Kaputt', 'unreadable', [0]], ['Variabel', 'unsupported', [0]]])
  })
  test('content whose font use cannot be read fails, it is never treated as unused', async () => {
    const f = await fixture('R24')
    await expect(cleanFonts(f.bytes)).rejects.toBeInstanceOf(FontCleanError)
  })
})

describe('the font check finds a deliberately left glyph, per format and check', () => {
  const after = async (id: string) => { const f = await fixture(id), { composed, cleaned } = await pipeline(f); return { f, composed, cleaned: cleaned.bytes } }
  const expectFinding = async (bytes: Uint8Array, problem: string, glyph?: string | number) => {
    const found = fontFindings(await verifyAll(bytes))
    expect(found.map(x => x.problem)).toContain(problem)
    if (glyph !== undefined) expect(found.filter(x => x.problem === problem).map(x => x.glyph)).toContain(glyph)
  }
  test('TrueType subset (Type0): the original program back → outline of the 7', async () => {
    const { composed, cleaned } = await after('R22')
    await expectFinding(await editFont(cleaned, composed, 'NotoSans-Regular', (font, original, doc) => setProgram(doc, font, programOf(original).bytes)), 'outline')
  })
  test('simple TrueType: the 7 kept by mistake → outline; only its component kept → outline of the component', async () => {
    const { composed, cleaned } = await after('R35')
    const original = minimalTrueType()
    await expectFinding(await editFont(cleaned, composed, 'MinimalTT', (font, _, doc) => setProgram(doc, font, cleanSfntProgram(original, new Set([1, 2, 3, 4, 5, 6])).bytes)), 'outline', 3)
    await expectFinding(await editFont(cleaned, composed, 'MinimalTT', (font, _, doc) => setProgram(doc, font, cleanSfntProgram(original, new Set([1, 2, 4, 5, 6, 7])).bytes)), 'outline', 7)
  })
  test('simple TrueType: cmap entry, post name or an extra table left → cmap / glyph-name / table', async () => {
    const { composed, cleaned } = await after('R35')
    const swap = (tag: string, data?: Uint8Array) => editFont(cleaned, composed, 'MinimalTT', (font, _, doc) => {
      const sfnt = readSfnt(programOf(font).bytes)
      sfnt.tables.set(tag, data ?? readSfnt(minimalTrueType()).tables.get(tag)!)
      setProgram(doc, font, writeSfnt(sfnt.version, sfnt.tables))
    })
    await expectFinding(await swap('cmap'), 'cmap')
    await expectFinding(await swap('post'), 'glyph-name')
    await expectFinding(await swap('kern', Uint8Array.of(0, 0, 0, 0)), 'table')
  })
  test('OpenType-CFF: the 7 kept by mistake → outline', async () => {
    const { composed, cleaned } = await after('R35')
    await expectFinding(await editFont(cleaned, composed, 'MinimalOTF', (font, original, doc) => setProgram(doc, font, programOf(original).bytes)), 'outline')
  })
  for (const name of ['MinimalCFF', 'MinimalCID']) test(`${name}: charstring of the 7 back → outline; its local subroutine left → subr; its name left → glyph-name`, async () => {
    const { composed, cleaned } = await after('R23')
    const edit = (change: (cff: ReturnType<typeof readCff>, original: ReturnType<typeof readCff>) => void) => editFont(cleaned, composed, name, (font, original, doc) => {
      const cff = readCff(programOf(font).bytes); change(cff, readCff(programOf(original).bytes)); setProgram(doc, font, writeCff(cff))
    })
    await expectFinding(await edit((cff, original) => { cff.charstrings[3] = original.charstrings[3]; cff.privates[0].subrs = original.privates[0].subrs }), 'outline', 3)
    await expectFinding(await edit((cff, original) => { cff.privates[0].subrs = original.privates[0].subrs }), 'subr', 'Subr 0')
    if (name === 'MinimalCFF') await expectFinding(await edit(cff => { cff.charset[3] = 24 }), 'glyph-name', 'seven')
  })
  test('CFF: a global subroutine only removed glyphs used → gsubr finding', async () => {
    const bytes = await minimalDoc('Type1C', 'AB'), cleaned = (await cleanFonts(bytes)).bytes
    expect(await verifyAll(cleaned)).toEqual([])
    await expectFinding(await editFont(cleaned, bytes, 'Minimal', (font, original, doc) => {
      const cff = readCff(programOf(font).bytes); cff.gsubrs = readCff(programOf(original).bytes).gsubrs; setProgram(doc, font, writeCff(cff))
    }), 'subr', 'GSubr 0')
  })
  test("CFF with its own encoding: the 7's code left → encoding", async () => {
    const bytes = await minimalDoc('Type1C', 'AB', { encoding: true }), cleaned = (await cleanFonts(bytes)).bytes
    expect(await verifyAll(cleaned)).toEqual([])
    await expectFinding(await editFont(cleaned, bytes, 'Minimal', (font, _, doc) => {
      const cff = readCff(programOf(font).bytes); cff.encoding!.codes[3] = 55; setProgram(doc, font, writeCff(cff))
    }), 'encoding')
  })
  test('Type1: charstring of the 7 back → outline; empty but named → glyph-name; its subroutine left → subr; encoding entry left → encoding', async () => {
    const { composed, cleaned } = await after('R29')
    const edit = (change: (t1: ReturnType<typeof readType1>, original: ReturnType<typeof readType1>) => void) => editFont(cleaned, composed, 'MinimalType1', (font, original, doc) => {
      const read = (f: PDFDict) => { const { stream, bytes } = programOf(f); const n = (k: string) => Number(stream.dict.lookup(PDFName.of(k))!.toString()); return readType1(bytes, { length1: n('Length1'), length2: n('Length2'), length3: n('Length3') }) }
      const t1 = read(font); change(t1, read(original))
      const out = writeType1(t1); setProgram(doc, font, out.bytes, { Length1: out.length1, Length2: out.length2, Length3: out.length3 })
    })
    await expectFinding(await edit((t1, o) => { t1.charStrings.set('seven', o.charStrings.get('seven')!); t1.subrs = o.subrs }), 'outline', 'seven')
    await expectFinding(await edit(t1 => { t1.charStrings.set('seven', Uint8Array.of(139, 139, 13, 14)) }), 'glyph-name', 'seven')
    await expectFinding(await edit((t1, o) => { t1.subrs = o.subrs }), 'subr', 'Subr 0')
    await expectFinding(await edit(t1 => { t1.clear = t1.clear.replace('/Encoding StandardEncoding def', '/Encoding 256 array\ndup 55 /seven put\nreadonly def') }), 'encoding')
  })
  test('Type3: CharProc of the 7 back → outline; an empty one under its name → glyph-name', async () => {
    const { composed, cleaned } = await after('R30')
    const name = [...fontsByName(await load(cleaned)).keys()][0]
    await expectFinding(await editFont(cleaned, composed, name, (font, original) => font.lookup(PDFName.of('CharProcs'), PDFDict).set(PDFName.of('seven'), original.lookup(PDFName.of('CharProcs'), PDFDict).get(PDFName.of('seven'))!)), 'outline', 'seven')
    await expectFinding(await editFont(cleaned, composed, name, (font, _, doc) => font.lookup(PDFName.of('CharProcs'), PDFDict).set(PDFName.of('seven'), doc.context.register(doc.context.flateStream('500 0 d0')))), 'glyph-name', 'seven')
  })
  test('side tables left (R22, R32): ToUnicode, Differences, CharSet, CIDSet', async () => {
    const r22 = await after('R22'), r32 = await after('R32')
    const restore = (bytes: Uint8Array, reference: Uint8Array, font: string, key: string, where: 'font' | 'descriptor') => editFont(bytes, reference, font, (f, o) => {
      const [target, source] = where === 'font' ? [f, o] : [descriptorOf(f), descriptorOf(o)]
      // Copy the original object into this file; its reference would point at the cleaned object here.
      const value = source.lookup(PDFName.of(key))!
      target.set(PDFName.of(key), value instanceof PDFRawStream || value instanceof PDFDict || value instanceof PDFArray ? f.context.register(value.clone(f.context)) : value)
    })
    await expectFinding(await restore(r22.cleaned, r22.composed, 'NotoSans-Regular', 'ToUnicode', 'font'), 'to-unicode')
    await expectFinding(await restore(r32.cleaned, r32.composed, 'MinimalCFF', 'Encoding', 'font'), 'differences', 'seven')
    await expectFinding(await restore(r32.cleaned, r32.composed, 'MinimalCFF', 'CharSet', 'descriptor'), 'charset', 'seven')
    await expectFinding(await restore(r32.cleaned, r32.composed, 'NotoSans-Regular', 'CIDSet', 'descriptor'), 'cidset')
  })
})

test('the cleaner is framework- and DOM-free so it can run in the export worker', async () => {
  const { readdirSync, readFileSync } = await import('node:fs')
  for (const file of readdirSync('src/core/redaction').filter(f => f.startsWith('fontClean'))) {
    expect(readFileSync(`src/core/redaction/${file}`, 'utf8'), file).not.toMatch(/\b(document|window|HTMLCanvasElement|OffscreenCanvas|react)\b/)
  }
})
