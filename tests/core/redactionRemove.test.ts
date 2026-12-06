// T26.2: precise removal of text under redaction areas, checked by the independent verifier (T26.1).
// Font findings (`font`, `font-unchecked`) are allowed here on purpose: cleaning fonts is T26.2b.
import { describe, expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, StandardFonts } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../../src/core/sourceText/contentTokens'
import { decodeStream, latin1 } from '../../src/core/redaction/streams'
import { verifyRedaction, type VerifyArea, type VerifyFinding } from '../../src/core/redaction/verify'
import { FALLBACK_REASONS, removeUnderAreas, type FallbackReason, type PagePlan } from '../../src/core/redaction/remove'
import { fixture } from './redactionVerifyFixture'
import { compareKept, glyphsOf, pdfjsText } from './redactionRemoveGlyphs'

/** Cleaning fonts is T26.2b: until then these are the only findings a precise page may leave. */
const FONT_KINDS = new Set<VerifyFinding['kind']>(['font', 'font-unchecked'])
const notFont = (findings: readonly VerifyFinding[]) => findings.filter(f => !FONT_KINDS.has(f.kind))
const pagesWith = (areas: readonly VerifyArea[]) => [...new Set(areas.map(a => a.pageIndex))].sort()
const words = (items: { str: string }[]) => items.map(i => i.str).join(' ').replace(/\s+/g, ' ')
const pageCount = async (bytes: Uint8Array) => (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount()

/** Text that must stay readable per case, per page with an area. */
const KEPT: Record<string, Record<number, string[]>> = {
  R1: { 0: ['Mieterin Erika', 'wohnt hier.', 'Zweite Zeile bleibt lesbar.'] },
  R2: { 0: ['Kon', 'to:', 'Ende'] },
  R3: { 0: ['Wort eins', 'Wort zwei'] },
  R4: { 0: ['Bleibt stehen'], 1: ['Querformat'] },
  R5: { 0: ['Kontonummer', 'Ende'] },
  R6: { 0: [] }, // without ToUnicode pdf.js cannot name the characters; positions are still compared
  R9: { 0: ['Weiss', 'Geclippt', 'Unter Bild', 'Ebene'] },
  R10: { 0: ['Formular Innen', 'Seite selbst'] },
  R11: { 0: ['Geteilter', 'Seite eins'] },
  R19: { 0: ['Sichtbar'] },
  R22: { 0: ['Kennung', 'Code'] },
  R23: { 0: [] }, R29: { 0: [] }, R30: { 0: [] },
}
/** R1–R6, R9–R11, R19 are this ticket; R22, R23, R29, R30 show the same removal for TrueType, CFF, Type1 and Type3 text. */
const PRECISE = Object.keys(KEPT)

describe('precise pages pass the verifier except for font findings (T26.2b)', () => {
  for (const id of PRECISE) test(id, async () => {
    const f = await fixture(id), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans.map(p => p.kind)).toEqual(pagesWith(f.areas).map(() => 'precise'))
    const report = await verifyRedaction(bytes, f.areas, f.canaries)
    expect(notFont(report.findings)).toEqual([])
    expect(report.inspected.glyphs).toBeGreaterThan(0)
  })
})

describe('kept glyphs stay on their place (0.01 pt), removed ones are counted', () => {
  for (const id of PRECISE) test(id, async () => {
    const f = await fixture(id), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
    for (let page = 0; page < await pageCount(f.bytes); page++) {
      const removed = compareKept(await glyphsOf(f.bytes, page), await glyphsOf(bytes, page))
      const plan = plans.find(p => p.pageId === String(page))
      expect(removed.length, `Seite ${page + 1}`).toBe(plan?.kind === 'precise' ? plan.removed.glyphs : 0)
      if (plan) expect(removed.length).toBeGreaterThan(0)
    }
  })
})

describe('text outside the areas stays readable for pdf.js, the removed text is gone', () => {
  for (const id of PRECISE) test(id, async () => {
    const f = await fixture(id), { bytes } = await removeUnderAreas(f.bytes, f.areas)
    for (const page of pagesWith(f.areas)) {
      const before = await glyphsOf(f.bytes, page), items = await pdfjsText(bytes, page), text = words(items)
      for (const kept of KEPT[id][page] ?? []) expect(text, `Seite ${page + 1}`).toContain(kept)
      for (const secret of f.canaries.texts) expect(text).not.toContain(secret)
      // pdf.js places every remaining run where a glyph stood before: the compensation numbers are exact.
      for (const item of items.filter(i => i.str.trim())) expect(before.some(g => Math.abs(g.x - item.x) <= 0.01 && Math.abs(g.y - item.y) <= 0.01), `${item.str} bei ${item.x}, ${item.y}`).toBe(true)
    }
  })
})

/** The operators of a page's content stream, with their operands. */
async function operators(bytes: Uint8Array, pageIndex: number) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), contents = doc.getPage(pageIndex).node.lookup(PDFName.of('Contents'))
  const streams = contents instanceof PDFArray ? contents.asArray().map(r => doc.context.lookup(r) as PDFRawStream) : [contents as PDFRawStream]
  const out: { op: string; operands: ContentToken[] }[] = []
  let operands: ContentToken[] = []
  for (const t of contentTokens(streams.map(s => latin1(decodeStream(s).bytes)).join('\n'), 0, { length: 64 << 20, tokens: 1 << 24 })) {
    if (t.kind === 'operator') { out.push({ op: t.raw, operands }); operands = [] } else operands.push(t)
  }
  return out
}

test('R2: the three removed glyphs and their kerning become one compensation number', async () => {
  const f = await fixture('R2'), { bytes } = await removeUnderAreas(f.bytes, f.areas)
  const tj = (await operators(bytes, 0)).find(o => o.op === 'TJ')!.operands[0].items!
  expect(tj.map(t => t.kind)).toEqual(['string', 'number', 'string', 'number', 'string'])
  expect(tj[1].raw).toBe('-20')
  expect(latin1(tj[2].bytes!)).toMatch(/^to: ?$/)
  expect(latin1(tj[4].bytes!)).toMatch(/^ ?Ende$/)
  expect(['-15', '25', '-10']).not.toContain(tj[3].raw)
})

test('R7: Type3 glyphs whose position cannot be read safely send the page to the image fallback, nothing is changed', async () => {
  const f = await fixture('R7'), result = await removeUnderAreas(f.bytes, f.areas)
  expect(result.plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'type3-geometry' }])
  expect(result.bytes).toEqual(f.bytes)
})

test('R24: a content stream over 512 KB and an unknown operator fall back per page', async () => {
  const f = await fixture('R24'), { plans } = await removeUnderAreas(f.bytes, f.areas)
  expect(plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'content-too-large' }, { kind: 'raster', pageId: '1', reason: 'unknown-operator' }])
})

describe('content that T26.3 removes falls back with a typed reason when it touches an area', () => {
  const cases: [string, FallbackReason][] = [['R12', 'inline-image'], ['R13', 'image-filter'], ['R14', 'image-filter'], ['R15', 'filled-path-crossing'], ['R16', 'filled-path-crossing'], ['R17', 'pattern-or-shading'], ['R18', 'annotation-appearance']]
  for (const [id, reason] of cases) test(`${id}: ${reason}`, async () => {
    const f = await fixture(id), { plans } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans).toEqual([{ kind: 'raster', pageId: '0', reason }])
  })
})

test('R11: the shared form and image are copied for page 1, page 2 keeps the very same objects', async () => {
  const f = await fixture('R11'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
  expect(plans[0]).toMatchObject({ kind: 'precise', removed: { images: 1 } })
  const [a, b] = await Promise.all([f.bytes, bytes].map(x => PDFDocument.load(x, { updateMetadata: false })))
  const head = (doc: PDFDocument, page: number) => doc.getPage(page).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).get(PDFName.of('Head')) as PDFRef
  const raw = (doc: PDFDocument, ref: PDFRef) => (doc.context.lookup(ref) as PDFRawStream).contents
  const content = (doc: PDFDocument, page: number) => (doc.context.lookup(doc.getPage(page).node.get(PDFName.of('Contents'))) as PDFRawStream).contents
  expect(head(b, 1)).toEqual(head(a, 1))
  expect(raw(b, head(b, 1))).toEqual(raw(a, head(a, 1)))
  expect(content(b, 1)).toEqual(content(a, 1))
  const logo = (doc: PDFDocument) => ((doc.context.lookup(head(doc, 1)) as PDFRawStream).dict.lookup(PDFName.of('Resources'), PDFDict).lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of('Logo')) as PDFRawStream).contents
  expect(logo(b)).toEqual(logo(a))
  // Page 1 draws a copy: the original form is still there for page 2 only.
  const used = (await operators(bytes, 0)).filter(o => o.op === 'Do').map(o => o.operands[0].raw)
  expect(used).not.toContain('/Head')
})

test('R19: ActualText and Alt of removed content are deleted in the content and the structure tree, tags stay', async () => {
  const f = await fixture('R19'), { bytes } = await removeUnderAreas(f.bytes, f.areas)
  const marks = (await operators(bytes, 0)).filter(o => o.op === 'BDC')
  expect(marks.map(m => m.operands[0].raw)).toEqual(['/P', '/Span', '/Figure'])
  expect(marks.map(m => m.operands[1].raw.replace(/\s+/g, ' '))).toEqual(['<</MCID 0>>', '<< /MCID 1 >>', '<< /MCID 2 >>'])
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), elems: PDFDict[] = []
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(PDFName.of('Type'))?.toString() === '/StructElem') elems.push(o)
  expect(elems.map(e => e.get(PDFName.of('S'))!.toString()).sort()).toEqual(['/Document', '/Figure', '/P', '/Span'])
  for (const e of elems) for (const key of ['ActualText', 'Alt', 'E', 'Lang']) expect(e.has(PDFName.of(key))).toBe(false)
})

// ---------- cases built here ----------
async function helvetica(content: (w: (text: string) => number) => string, extra?: (doc: PDFDocument, resources: PDFDict) => void) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
  const resources = doc.context.obj({ Font: { F1: font.ref } })
  extra?.(doc, resources)
  page.node.set(PDFName.of('Resources'), resources)
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content(t => font.widthOfTextAtSize(t, 12)))))
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
const box = (x: number, baseline: number, width: number): VerifyArea => ({ pageIndex: 0, x: x - 0.5, y: baseline - 0.207 * 12 - 0.5, width: width + 1, height: 0.925 * 12 + 1, fill: 'black' })

test("' and \" are rewritten without the removed text; spacing and lines stay exact; untouched ActualText stays", async () => {
  let areas: VerifyArea[] = []
  const bytes = await helvetica(w => {
    const spaced = (text: string) => [...text].reduce((x, c) => x + w(c) + 0.5 + (c === ' ' ? 2 : 0), 0)
    areas = [box(72 + w('Zweite '), 686, w('Geheim')), box(72 + spaced('Dritte '), 672, spaced('Geheim'))]
    return "/Span <</ActualText (Bleibt)>> BDC BT /F1 12 Tf 14 TL 72 700 Td (Erste Zeile) Tj EMC (Zweite Geheim Zeile) ' 2 0.5 (Dritte Geheim Ende) \" (Vierte) ' ET"
  })
  const { bytes: out, plans } = await removeUnderAreas(bytes, areas)
  expect(plans).toEqual([{ kind: 'precise', pageId: '0', removed: { glyphs: 16, images: 0, paths: 0, annotations: 0 } }])
  expect((await verifyRedaction(out, areas, { texts: ['Geheim'] })).findings).toEqual([])
  compareKept(await glyphsOf(bytes, 0), await glyphsOf(out, 0))
  const ops = await operators(out, 0)
  // The two lines with removed glyphs are rewritten; the untouched fourth line keeps its '.
  expect(ops.filter(o => o.op === "'").map(o => latin1(o.operands[0].bytes!))).toEqual(['Vierte'])
  expect(ops.map(o => o.op)).not.toContain('"')
  expect(ops.find(o => o.op === 'BDC')!.operands[1].raw).toBe('<</ActualText (Bleibt)>>')
  expect(words(await pdfjsText(out, 0))).toMatch(/Erste Zeile.*Zweite.*Zeile.*Dritte.*Ende.*Vierte/)
})

test('a form drawn twice on one page: only the drawing in the area gets a copy', async () => {
  let areas: VerifyArea[] = []
  const bytes = await helvetica(w => {
    areas = [box(72 + w('Stempel '), 710, w('Geheim'))]
    return 'q 1 0 0 1 72 700 cm /Fm Do Q q 1 0 0 1 72 500 cm /Fm Do Q'
  }, (doc, resources) => {
    const form = doc.context.register(doc.context.flateStream('BT /F1 12 Tf 0 10 Td (Stempel Geheim) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 30], Resources: { Font: resources.get(PDFName.of('Font')) as PDFDict } }))
    resources.set(PDFName.of('XObject'), doc.context.obj({ Fm: form }))
  })
  const { bytes: out } = await removeUnderAreas(bytes, areas)
  expect(notFont((await verifyRedaction(out, areas, { texts: [] })).findings)).toEqual([])
  const removed = compareKept(await glyphsOf(bytes, 0), await glyphsOf(out, 0))
  expect(removed.map(g => g.y)).toEqual(Array(7).fill(710)) // " Geheim" of the first drawing only
  const drawn = (await operators(out, 0)).filter(o => o.op === 'Do').map(o => o.operands[0].raw)
  expect(drawn[0]).not.toBe('/Fm')
  expect(drawn[1]).toBe('/Fm')
})

test('removing glyphs of clipping text (Tr 7) would change the clip outside the area: fallback', async () => {
  let areas: VerifyArea[] = []
  const bytes = await helvetica(w => { areas = [box(72 + w('Clip '), 700, w('Geheim'))]; return 'BT 7 Tr /F1 12 Tf 72 700 Td (Clip Geheim) Tj ET 0 0 595 842 re f' })
  expect((await removeUnderAreas(bytes, areas)).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'unknown-operator' }])
})

test('page ids name the plans; pages without areas are not planned', async () => {
  const f = await fixture('R4'), { plans } = await removeUnderAreas(f.bytes, f.areas.slice(1), { pageIds: ['a', 'b'] })
  expect(plans.map((p: PagePlan) => p.pageId)).toEqual(['b'])
})

test('every fallback reason of Teil A is listed', () => {
  expect([...FALLBACK_REASONS].sort()).toEqual(['annotation-appearance', 'content-too-large', 'filled-path-crossing', 'image-filter', 'inline-image', 'pattern-or-shading', 'shared-object', 'type3-geometry', 'unknown-operator', 'verification-failed'])
})

describe('the checks used above find a deliberate residue', () => {
  test('the position comparison reports a kept glyph shifted by 0.024 pt', async () => {
    const f = await fixture('R1'), { bytes } = await removeUnderAreas(f.bytes, f.areas)
    const doc = await PDFDocument.load(bytes, { updateMetadata: false }), page = doc.getPage(0)
    const stream = doc.context.lookup(page.node.get(PDFName.of('Contents'))) as PDFRawStream
    const shifted = latin1(decodeStream(stream).bytes).replace(/(> )(-?\d+(?:\.\d+)?)( <)/, (_, a, n, b) => `${a}${Number(n) - 2}${b}`)
    expect(shifted).not.toBe(latin1(decodeStream(stream).bytes))
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(shifted)))
    const tampered = new Uint8Array(await doc.save({ useObjectStreams: false }))
    await expect(async () => compareKept(await glyphsOf(f.bytes, 0), await glyphsOf(tampered, 0))).rejects.toThrow(/nicht an einer Originalstelle/)
  })
  test('the verifier reports what the remover was not told to remove', async () => {
    const f = await fixture('R1'), elsewhere = { ...f.areas[0], y: f.areas[0].y - 300 }
    const { bytes } = await removeUnderAreas(f.bytes, [elsewhere])
    const kinds = new Set((await verifyRedaction(bytes, f.areas, f.canaries)).findings.map(x => x.kind))
    expect(kinds).toEqual(new Set(['glyph', 'canary']))
  })
})
