// T26.4b: leftovers found by an independent review of the precise redaction.
// Each case failed before its fix; every new check of the verifier has a counter-test
// that plants exactly the leftover it must find.
import { describe, expect, test } from 'vitest'
import { say } from '../../src/i18n'
import { PDFDict, PDFDocument, PDFName, PDFString, StandardFonts, type PDFFont } from 'pdf-lib'
import { removeUnderAreas } from '../../src/core/redaction/remove'
import { verifyRedaction, type VerifyArea } from '../../src/core/redaction/verify'
import { compareKept, glyphsOf } from './redactionRemoveGlyphs'
import { operators, pageContent } from './redactionRemoveContentHelpers'

const bytesOf = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0))
async function onePage(content: string | Uint8Array, pages = 1) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  for (let n = 0; n < pages; n++) {
    const page = doc.addPage([400, 400])
    page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: font.ref } }))
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(typeof content === 'string' ? bytesOf(content) : content)))
  }
  return { bytes: await doc.save(), font }
}
/** An area around `word` of a line set at (x, y) in 12 pt Helvetica after `before`. */
const around = (font: PDFFont, before: string, word: string, x = 50, y = 300, size = 12): VerifyArea =>
  ({ pageIndex: 0, x: x + font.widthOfTextAtSize(before, size) + 1, y: y - 2, width: font.widthOfTextAtSize(word, size) - 2, height: size, fill: 'black' })
const numbersIn = async (bytes: Uint8Array) => (await operators(bytes)).filter(o => o.op === 'TJ').flatMap(o => o.operands[0].items!.filter(i => i.kind === 'number').map(i => Number(i.raw)))

describe('finding 1: a compensation number only stays where later text depends on it', () => {
  test('nothing after the removed name: no number, so "John Smith" and "Jane Smith" give the same page', async () => {
    const outputs: string[] = []
    for (const name of ['John Smith', 'Jane Smith']) {
      const { bytes, font } = await onePage(`BT /F1 12 Tf 24 TL 50 300 Td (Name: ${name}) Tj T* (Zweite Zeile) Tj ET`)
      const { bytes: out, plans } = await removeUnderAreas(bytes, [around(font, 'Name:', ` ${name}`)], { paintBars: false })
      expect(plans[0].kind).toBe('precise')
      expect(await numbersIn(out)).toEqual([])
      compareKept(await glyphsOf(bytes, 0), await glyphsOf(out, 0))
      outputs.push((await pageContent(out)).text)
    }
    expect(outputs[0]).toBe(outputs[1])
  })

  test('a whole Tj removed before Td, Tm, ET or a quote operator leaves no number', async () => {
    for (const after of ['0 -20 Td (Weiter) Tj', '1 0 0 1 50 250 Tm (Weiter) Tj', "(Weiter) '", '0 0 (Weiter) "']) {
      const { bytes, font } = await onePage(`BT /F1 12 Tf 20 TL 50 300 Td (Anfang ) Tj (Geheimnis) Tj ${after} ET`)
      const { bytes: out } = await removeUnderAreas(bytes, [around(font, 'Anfang ', 'Geheimnis')], { paintBars: false })
      expect(await numbersIn(out), after).toEqual([])
      compareKept(await glyphsOf(bytes, 0), await glyphsOf(out, 0))
    }
  })

  test('text after the removed word in the same TJ or a later Tj keeps its place through one number', async () => {
    const { bytes, font } = await onePage('BT /F1 12 Tf 50 300 Td (Konto ) Tj (Geheim) Tj ( ) Tj (Wort) Tj /F1 10 Tf (, Ende) Tj ET')
    const area = around(font, 'Konto ', 'Geheim Wort')
    const { bytes: out } = await removeUnderAreas(bytes, [area], { paintBars: false })
    const removed = compareKept(await glyphsOf(bytes, 0), await glyphsOf(out, 0))
    expect(removed.length).toBe('Geheim Wort'.length)
    // One number carries the whole gap, written once (no width per word).
    expect((await numbersIn(out)).length).toBe(1)
    expect((await verifyRedaction(out, [area], { texts: [] })).findings).toEqual([])
  })

  test('a number in front of kept glyphs of the same TJ stays', async () => {
    const { bytes, font } = await onePage('BT /F1 12 Tf 50 300 Td [(Name ) -40 (Geheim) 20 ( bleibt)] TJ T* ET')
    const { bytes: out } = await removeUnderAreas(bytes, [around(font, 'Name ', 'Geheim', 50 + 0.48)], { paintBars: false })
    compareKept(await glyphsOf(bytes, 0), await glyphsOf(out, 0))
    expect((await numbersIn(out)).length).toBe(1)
  })

  test('with Tc set, a later Tj after a fully removed one is still placed exactly', async () => {
    const { bytes, font } = await onePage('BT /F1 12 Tf 0.5 Tc 50 300 Td (Geheim) Tj (Rest) Tj ET')
    const area: VerifyArea = { pageIndex: 0, x: 50.3, y: 298, width: font.widthOfTextAtSize('Geheim', 12) + 6 * 0.5 - 1, height: 12, fill: 'black' }
    const { bytes: out } = await removeUnderAreas(bytes, [area], { paintBars: false })
    expect(compareKept(await glyphsOf(bytes, 0), await glyphsOf(out, 0)).length).toBe(6)
  })
})

describe('finding 1: the verifier reports a number that carries nothing (width-residue)', () => {
  test('counter-test: a planted trailing number over the area is found', async () => {
    const { bytes, font } = await onePage('BT /F1 12 Tf 24 TL 50 300 Td [(Name:) -5558] TJ T* (Zweite Zeile) Tj ET')
    const report = await verifyRedaction(bytes, [around(font, 'Name:', ' John Smith')], { texts: [] })
    expect(report.findings).toEqual([expect.objectContaining({ kind: 'width-residue', pageIndex: 0 })])
  })

  test('counter-test: also when a later TJ shows nothing and the text object ends', async () => {
    const { bytes, font } = await onePage('BT /F1 12 Tf 50 300 Td (Name:) Tj [-5558] TJ ET')
    const report = await verifyRedaction(bytes, [around(font, 'Name:', ' John Smith')], { texts: [] })
    expect(report.findings.map(f => f.kind)).toEqual(['width-residue'])
  })

  test('a number that places later text is no finding, nor a trailing number away from every area', async () => {
    const { bytes, font } = await onePage('BT /F1 12 Tf 50 300 Td [(Name:) -5558 (.)] TJ ET BT /F1 12 Tf 50 200 Td [(Andere Zeile) -300] TJ ET')
    const report = await verifyRedaction(bytes, [around(font, 'Name:', ' John Smith')], { texts: [] })
    expect(report.findings).toEqual([])
  })
})

const inlineImage = (data: string, dict = '/W 1 /H 1 /BPC 8 /CS /G') => `q 10 0 0 10 300 50 cm BI ${dict} ID ${data} EI Q`
async function composedAndFinished(content: string, pages = 1) {
  const { bytes, font } = await onePage(content, pages)
  const { inspectPages } = await import('../../src/core/pdf/pageOperations')
  const { composeRedaction, finishRedaction } = await import('../../src/core/pdf/redactionPipeline')
  const list = (await inspectPages(bytes, 'x.pdf', 'original')).map(p => ({ ...p, sourceId: 'original' }))
  const state = { overlays: [], pages: list, pageSources: [], redactions: [{ id: 'r1', pageId: list[0].id, ...around(font, 'Name ', 'Geheim'), pageIndex: undefined }] }
  const composed = await composeRedaction({ original: bytes, state } as never)
  const finished = await finishRedaction({ removed: composed.removed, pages: list as never, rasters: [], areas: composed.areas, canaries: [], vanish: composed.vanish })
  return { composed, finished }
}

describe('finding 5: inline images are skipped, not refused, when they lie outside every area', () => {
  test('an inline image beside the area on the same page', async () => {
    const { composed, finished } = await composedAndFinished(`BT /F1 12 Tf 50 300 Td (Name Geheim) Tj ET ${inlineImage('\x80')}`)
    expect(composed.plans.map(p => p.kind)).toEqual(['precise'])
    expect(finished).toMatchObject({ kind: 'done', findings: [] })
  })

  test('an inline image on a page without an area', async () => {
    const { bytes, font } = await onePage(`BT /F1 12 Tf 50 300 Td (Name Geheim) Tj ET ${inlineImage('\x80')}`, 2)
    const { inspectPages } = await import('../../src/core/pdf/pageOperations')
    const { composeRedaction, finishRedaction } = await import('../../src/core/pdf/redactionPipeline')
    const list = (await inspectPages(bytes, 'x.pdf', 'original')).map(p => ({ ...p, sourceId: 'original' }))
    const state = { overlays: [], pages: list, pageSources: [], redactions: [{ id: 'r1', pageId: list[1].id, ...around(font, 'Name ', 'Geheim'), pageIndex: undefined }] }
    const composed = await composeRedaction({ original: bytes, state } as never)
    const finished = await finishRedaction({ removed: composed.removed, pages: list as never, rasters: [], areas: composed.areas, canaries: [], vanish: composed.vanish })
    expect(finished).toMatchObject({ kind: 'done', findings: [] })
  })

  test('the secure composition keeps a colour space an inline image names', async () => {
    const { resourceUses } = await import('../../src/core/pdf/redactionSafety')
    expect(resourceUses(inlineImage('\x80', '/W 1 /H 1 /BPC 8 /CS /Cs1')).get('ColorSpace')).toEqual(new Set(['Cs1']))
    expect(resourceUses(inlineImage('\x80', '/W 1 /H 1 /BPC 8 /CS [/I /Cs2 1 <0000ff>]')).get('ColorSpace')).toEqual(new Set(['Cs2']))
    expect(resourceUses(inlineImage('\x80')).get('ColorSpace')).toBeUndefined()
  })
})

describe('finding 5: both lexers find the same end of an inline image or refuse it', () => {
  const hidden = 'BT /F1 12 Tf 50 300 Td (Geheim) Tj ET'
  test('hex data ending in ">EI" ends there: the text after it is read, not swallowed', async () => {
    const { contentTokens } = await import('../../src/core/sourceText/contentTokens')
    const { resourceUses } = await import('../../src/core/pdf/redactionSafety')
    const content = `BI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID 80>EI ${hidden} BI /W 1 /H 1 /BPC 8 /CS /G ID x EI`
    expect(contentTokens(content).filter(t => t.kind === 'operator').map(t => t.raw)).toEqual(['BI', 'BT', 'Tf', 'Td', 'Tj', 'ET', 'BI'])
    expect(resourceUses(content).get('Font')).toEqual(new Set(['F1']))
  })
  test('raw data with "EI" not after white space is refused by both (readers disagree on such data)', async () => {
    const { contentTokens } = await import('../../src/core/sourceText/contentTokens')
    const { resourceUses } = await import('../../src/core/pdf/redactionSafety')
    const content = `BI /W 2 /H 1 /BPC 8 /CS /G ID xEI ${hidden} BI /W 1 /H 1 /BPC 8 /CS /G ID x EI`
    expect(() => contentTokens(content)).toThrow()
    expect(() => resourceUses(content)).toThrow()
  })
  test('an /L length that does not reach the EI is refused', async () => {
    const { contentTokens } = await import('../../src/core/sourceText/contentTokens')
    expect(() => contentTokens('BI /W 1 /H 1 /BPC 8 /CS /G /L 1 ID xy EI')).toThrow()
    expect(contentTokens('BI /W 1 /H 1 /BPC 8 /CS /G /L 2 ID xy EI Q').map(t => t.raw)).toEqual(['BI', 'Q'])
  })
  test('the verifier finds an inline image under an area; the remover puts a redacted copy in its place', async () => {
    const { bytes } = await onePage(inlineImage('\x80'))
    const area: VerifyArea = { pageIndex: 0, x: 298, y: 48, width: 14, height: 14, fill: 'black' }
    expect((await verifyRedaction(bytes, [area], { texts: [] })).findings.map(f => f.kind)).toContain('inline-image')
    const removed = await removeUnderAreas(bytes, [area])
    expect(removed.plans[0]).toMatchObject({ kind: 'precise', removed: { images: 1 } })
    expect((await verifyRedaction(removed.bytes, [area], { texts: [] })).findings.map(f => f.kind)).not.toContain('inline-image')
  })
})

describe('finding 7: canaries are not dropped for matching part of a resource name', () => {
  /** A page whose font has a pdf-lib name ("Helvetica-<digits>"), the text under the area is four of those digits. */
  async function digitsCase(note: boolean) {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([400, 400])
    page.drawText('x', { x: 10, y: 10, size: 8, font })
    const key = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).keys()[0].decodeText()
    const digits = /-(\d{4,})$/.exec(key)![1].slice(0, 4)
    page.drawText(`Konto ${digits}`, { x: 50, y: 300, size: 12, font })
    if (note) page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [300, 50, 320, 70], Contents: PDFString.of(`Kopie ${digits}`) })]))
    const bytes = await doc.save()
    const { inspectPages } = await import('../../src/core/pdf/pageOperations')
    const { composeRedaction, finishRedaction } = await import('../../src/core/pdf/redactionPipeline')
    const list = (await inspectPages(bytes, 'x.pdf', 'original')).map(p => ({ ...p, sourceId: 'original' }))
    const area = around(font, 'Konto ', digits)
    const state = { overlays: [], pages: list, pageSources: [], redactions: [{ id: 'r1', pageId: list[0].id, x: area.x, y: area.y, width: area.width, height: area.height, fill: 'black' }] }
    const composed = await composeRedaction({ original: bytes, state } as never)
    return finishRedaction({ removed: composed.removed, pages: list as never, rasters: [], areas: composed.areas, canaries: [digits], vanish: composed.vanish })
  }
  test('counter-test: a copy of the digits in a note is found, although they are part of the font name', async () => {
    const finished = await digitsCase(true)
    expect(finished.kind === 'done' && finished.findings.map(f => f.kind)).toContain('canary')
  })
  test('without a copy there is no finding: the font name itself is no leftover', async () => {
    expect(await digitsCase(false)).toMatchObject({ kind: 'done', findings: [] })
  })
})

describe('finding 6: an image or form redacted on one page is not kept as original for another drawing', () => {
  const pixels = Uint8Array.from({ length: 64 }, (_, i) => 20 + i * 3)
  /** Page contents (one per page) drawing the image /X and the form /Fm; /Sh is a gradient of too many parts to be cut. */
  async function sharedDoc(contents: string[]) {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
    const image = doc.context.register(doc.context.flateStream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
    const form = doc.context.register(doc.context.flateStream(bytesOf('BT /F1 12 Tf 0 5 Td (Kopf Geheim) Tj ET'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 20], Resources: { Font: { F1: font.ref } } }))
    const shading = doc.context.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 1, 0], Function: { FunctionType: 3, Domain: [0, 1], Functions: Array(9).fill({ FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 }), Bounds: [1, 2, 3, 4, 5, 6, 7, 8].map(n => n / 9), Encode: Array(9).fill([0, 1]).flat() } })
    for (const content of contents) {
      const page = doc.addPage([400, 400])
      page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: font.ref }, XObject: { X: image, Fm: form }, Shading: { Sh: shading } }))
      page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(bytesOf(content))))
    }
    return { bytes: await doc.save(), font }
  }
  const imageStreams = async (bytes: Uint8Array) => {
    const doc = await PDFDocument.load(bytes), { decodeStream } = await import('../../src/core/redaction/streams'), { PDFRawStream } = await import('pdf-lib')
    return doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image').map(([ref, o]) => ({ ref, data: decodeStream(o as never).bytes }))
  }
  const drawnImage = async (bytes: Uint8Array, page: number, name: string) => {
    const doc = await PDFDocument.load(bytes)
    return doc.getPage(page).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).get(PDFName.of(name))!.toString()
  }
  const draw = 'q 80 0 0 80 100 100 cm /X Do Q'
  const leftHalf: VerifyArea = { pageIndex: 0, x: 95, y: 95, width: 45, height: 90, fill: 'black' }

  test('the other page, which clips the redacted part away, draws the same redacted copy; the original is gone', async () => {
    const { bytes } = await sharedDoc([draw, `q 140 100 40 80 re W n ${draw} Q`])
    const { bytes: out, plans } = await removeUnderAreas(bytes, [leftHalf])
    expect(plans.map(p => p.kind)).toEqual(['precise'])
    const images = await imageStreams(out)
    expect(images.length).toBe(1)
    expect(images[0].data).not.toEqual(pixels)
    expect(await drawnImage(out, 1, 'X')).toBe(images[0].ref.toString())
  })

  test('the same page drawing the image a second time outside the area also gets the copy', async () => {
    const { bytes } = await sharedDoc([`${draw} q 20 0 0 20 300 300 cm /X Do Q`])
    const { bytes: out } = await removeUnderAreas(bytes, [leftHalf])
    const images = await imageStreams(out)
    expect(images.length).toBe(1)
    expect(images[0].data).not.toEqual(pixels)
  })

  test('two pages redacting different parts end with one copy that lacks both', async () => {
    const { bytes } = await sharedDoc([draw, draw])
    const topHalf: VerifyArea = { pageIndex: 1, x: 95, y: 140, width: 90, height: 50, fill: 'black' }
    const { bytes: out } = await removeUnderAreas(bytes, [leftHalf, topHalf])
    const images = await imageStreams(out)
    expect(images.length).toBe(1)
    // Row 0 is the top: its right half (only under page 2's area) and the bottom left (only under page 1's) are both gone.
    expect(images[0].data[7]).toBe(0)
    expect(images[0].data[7 * 8]).toBe(0)
    expect(images[0].data[7 * 8 + 7]).toBe(pixels[7 * 8 + 7])
    for (const page of [0, 1]) expect(await drawnImage(out, page, 'Rd1')).toBe(images[0].ref.toString())
  })

  test('a shared form: the hidden copy of the word on the other page is gone too (canary)', async () => {
    const { bytes, font } = await sharedDoc(['q 1 0 0 1 50 300 cm /Fm Do Q', 'q 0 0 30 400 re W n q 1 0 0 1 50 300 cm /Fm Do Q Q'])
    const area: VerifyArea = { ...around(font, 'Kopf ', 'Geheim'), y: 303 }
    const { bytes: out, plans } = await removeUnderAreas(bytes, [area])
    expect(plans.map(p => p.kind)).toEqual(['precise'])
    const { cleanFonts } = await import('../../src/core/redaction/fontClean')
    const report = await verifyRedaction((await cleanFonts(out)).bytes, [area], { texts: ['Geheim'] })
    expect(report.findings).toEqual([])
  })

  /** The whole run in Node (page images by pdf.js), as the app does it. */
  async function prepared(bytes: Uint8Array, areas: VerifyArea[]) {
    const { inspectPages } = await import('../../src/core/pdf/pageOperations')
    const { prepareRedaction } = await import('../../src/core/pdf/redactDocument')
    const { nodeEnv } = await import('./redactionEnv')
    const pages = await inspectPages(bytes, 'x.pdf'), ids = pages.map(p => p.id)
    const state = { pages, pageSources: [], overlays: [], redactions: areas.map((a, n) => ({ id: `r${n}`, pageId: ids[a.pageIndex], x: a.x, y: a.y, width: a.width, height: a.height, fill: a.fill })) }
    return prepareRedaction(bytes, state, nodeEnv())
  }
  test('a page that becomes an image keeps no object another page draws: that page becomes an image too', async () => {
    const { bytes } = await sharedDoc([`${draw} q /Sh sh Q`, `q 140 100 40 80 re W n ${draw} Q`])
    const result = await prepared(bytes, [leftHalf])
    expect(result.plans.map(p => p.kind === 'raster' && p.reason)).toEqual(['pattern-or-shading', 'shared-object'])
    expect((await imageStreams(new Uint8Array(result.source.bytes))).some(i => i.data.length === pixels.length)).toBe(false)
  })

  test('counter-test: an original that a copy should replace but that survives is refused at the end', async () => {
    const { bytes } = await sharedDoc([draw, `q 140 100 40 80 re W n ${draw} Q`])
    const { finishRedaction, KEPT_ORIGINAL } = await import('../../src/core/pdf/redactionPipeline')
    const { inspectPages } = await import('../../src/core/pdf/pageOperations')
    const list = (await inspectPages(bytes, 'x.pdf', 'original')).map(p => ({ ...p, sourceId: 'original' }))
    const removed = await removeUnderAreas(bytes, [leftHalf])
    expect(removed.vanish.length).toBe(1)
    // As if the copy had not reached page 2: the original page is used unchanged.
    await expect(finishRedaction({ removed: bytes, pages: list as never, rasters: [], areas: [leftHalf], canaries: [], vanish: removed.vanish })).rejects.toThrow(say(KEPT_ORIGINAL))
    expect(await finishRedaction({ removed: removed.bytes, pages: list as never, rasters: [], areas: [leftHalf], canaries: [], vanish: removed.vanish })).toMatchObject({ kind: 'done', findings: [] })
  })
})

test('finding 6: three drawings of one image on a page, each under its own area, end with one copy lacking all three', async () => {
  const doc = await PDFDocument.create(), pixels = Uint8Array.from({ length: 64 }, () => 200)
  const image = doc.context.register(doc.context.flateStream(pixels, { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
  const page = doc.addPage([400, 400])
  page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { X: image } }))
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(bytesOf('q 80 0 0 80 0 0 cm /X Do Q q 80 0 0 80 100 0 cm /X Do Q q 80 0 0 80 200 0 cm /X Do Q'))))
  const areas: VerifyArea[] = [0, 1, 2].map(n => ({ pageIndex: 0, x: n * 100 + n * 20 + 1, y: 50, width: 18, height: 18, fill: 'black' }))
  const { bytes } = await removeUnderAreas(await doc.save(), areas)
  const out = await PDFDocument.load(bytes), { PDFRawStream } = await import('pdf-lib'), { decodeStream } = await import('../../src/core/redaction/streams')
  const images = out.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')
  expect(images.length).toBe(1)
  const data = decodeStream(images[0][1] as never).bytes
  // Row 1 from the top (y 60–70): columns 0, 2 and 4 lie under the three areas.
  expect([0, 2, 4].map(col => data[8 + col])).toEqual([0, 0, 0])
  expect((await verifyRedaction(bytes, areas, { texts: [] })).findings).toEqual([])
})
