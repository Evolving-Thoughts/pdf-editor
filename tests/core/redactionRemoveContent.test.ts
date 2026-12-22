// T26.3: images, paths, annotations and structure under redaction areas, checked by the independent verifier.
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv, openView } from './redactionEnv'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString } from 'pdf-lib'
import { deflateSync } from 'node:zlib'
import { cleanFonts } from '../../src/core/redaction/fontClean'
import { decodeStream } from '../../src/core/redaction/streams'
import { removeUnderAreas, type FallbackReason } from '../../src/core/redaction/remove'
import { verifyRedaction, type VerifyArea } from '../../src/core/redaction/verify'
import { composePages, inspectPages } from '../../src/core/pdf/pageOperations'
import { fixture } from './redactionVerifyFixture'
import { pdfjsText } from './redactionRemoveGlyphs'
import { compareFills, comparePixels, compareStrokes, drawnImages, operators, paintedPaths, pageContent, type Painted } from './redactionRemoveContentHelpers'

const cleaned = async (bytes: Uint8Array) => (await cleanFonts(bytes)).bytes
const words = (items: { str: string }[]) => items.map(i => i.str).join(' ').replace(/\s+/g, ' ')
const rect = (x: number, y: number, width: number, height: number, fill: 'black' | 'white' = 'black'): VerifyArea => ({ pageIndex: 0, x, y, width, height, fill })
async function verified(bytes: Uint8Array, areas: readonly VerifyArea[], texts: string[] = []) {
  return (await verifyRedaction(await cleaned(bytes), areas, { texts })).findings
}
/** A one-page PDF from raw content; `extra` adds resources or objects. */
async function page(content: string | Uint8Array, extra?: (doc: PDFDocument, resources: PDFDict) => void | Promise<void>) {
  const doc = await PDFDocument.create(), p = doc.addPage([595, 842]), resources = doc.context.obj({})
  await extra?.(doc, resources)
  p.node.set(PDFName.of('Resources'), resources)
  p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)))
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
const setXObjects = (doc: PDFDocument, resources: PDFDict, entries: Record<string, PDFRef>) => resources.set(PDFName.of('XObject'), doc.context.obj(entries))
const imageStream = (doc: PDFDocument, data: Uint8Array, dict: Record<string, unknown>, raw = false) =>
  doc.context.register(raw ? doc.context.stream(data, { Type: 'XObject', Subtype: 'Image', ...dict } as never) : doc.context.flateStream(data, { Type: 'XObject', Subtype: 'Image', ...dict } as never))

// ---------- images ----------
describe('R8: scanned page with an invisible OCR layer', () => {
  test('pixels in the area get the fill colour, the OCR text in the area is gone, the OCR text next to it stays searchable', async () => {
    const f = await fixture('R8'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans).toEqual([{ kind: 'precise', pageId: '0', removed: { glyphs: 7, images: 1, paths: 0, annotations: 0 } }])
    expect(await verified(bytes, f.areas, f.canaries.texts)).toEqual([])
    const text = words(await pdfjsText(bytes, 0))
    expect(text).toContain('Rechnung Nummer')
    expect(text).toContain('vom Mai')
    expect(text).not.toContain('98765')
    const [before] = await drawnImages(f.bytes), [after] = await drawnImages(bytes)
    const { far, changed } = comparePixels(before, after, { x: 0, y: 0, width: 595, height: 842 }, f.areas)
    expect(far).toBe(0)
    expect(changed).toBeGreaterThan(10)
  })
})

describe('R13: Flate RGB, DCT, CMYK, Indexed and an image with SMask', () => {
  const placements = [[50, 650], [200, 650], [350, 650], [50, 450], [200, 450]].map(([x, y]) => ({ x, y, width: 100, height: 100 }))
  test('the verifier finds nothing; every image is rewritten as Flate', async () => {
    const f = await fixture('R13'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans).toEqual([{ kind: 'precise', pageId: '0', removed: { glyphs: 0, images: 5, paths: 0, annotations: 0 } }])
    expect(await verified(bytes, f.areas)).toEqual([])
    for (const image of await drawnImages(bytes)) expect(image.filter).toBe('FlateDecode')
  })
  test('pixels outside the areas are unchanged (Flate lossless, DCT decoded once)', async () => {
    const f = await fixture('R13'), { bytes } = await removeUnderAreas(f.bytes, f.areas)
    const before = await drawnImages(f.bytes), after = await drawnImages(bytes)
    expect(before[1].filter).toBe('DCTDecode')
    for (const [k, placement] of placements.entries()) {
      const { far, changed } = comparePixels(before[k], after[k], placement, f.areas)
      expect(far, `Bild ${k + 1}`).toBe(0)
      expect(changed, `Bild ${k + 1}`).toBeGreaterThan(0)
    }
  })
  test('the indexed image gets a palette entry for black; the soft mask is opaque in the area', async () => {
    const f = await fixture('R13'), { bytes } = await removeUnderAreas(f.bytes, f.areas), [, , , indexed, masked] = await drawnImages(bytes)
    const space = indexed.dict.lookup(PDFName.of('ColorSpace'), PDFArray)
    expect(Number(space.lookup(2)!.toString())).toBe(4)
    const table = space.lookup(3) as PDFHexString | PDFString
    expect(Array.from(table.asBytes().slice(12, 15))).toEqual([0, 0, 0])
    const mask = masked.dict.lookup(PDFName.of('SMask'))
    expect(mask).toBeInstanceOf(PDFRawStream)
    const alpha = (mask as PDFRawStream)
    expect(alpha.dict.lookup(PDFName.of('Filter'))?.toString()).toBe('/FlateDecode')
  })
})

describe('more image kinds: bit depths, Decode, predictors, stencil and explicit masks', () => {
  const n = 16
  const area = rect(100, 600, 50, 50)
  const draw = 'q 100 0 0 100 72 572 cm /Im Do Q'
  const cases: [string, (doc: PDFDocument) => PDFRef][] = [
    ['1 Bit Grau', doc => imageStream(doc, new Uint8Array(2 * n).fill(0b10110010), { Width: n, Height: n, ColorSpace: 'DeviceGray', BitsPerComponent: 1 })],
    ['4 Bit Grau mit Decode [1 0]', doc => imageStream(doc, Uint8Array.from({ length: 8 * n }, (_, i) => i * 37), { Width: n, Height: n, ColorSpace: 'DeviceGray', BitsPerComponent: 4, Decode: [1, 0] })],
    ['16 Bit RGB', doc => imageStream(doc, Uint8Array.from({ length: n * n * 6 }, (_, i) => i * 13), { Width: n, Height: n, ColorSpace: 'DeviceRGB', BitsPerComponent: 16 })],
    ['RGB mit PNG-Prädiktor', doc => {
      const rows: number[] = []
      for (let j = 0; j < n; j++) { rows.push(2); for (let i = 0; i < n * 3; i++) rows.push((i * 7 + j) & 255) }
      return imageStream(doc, new Uint8Array(deflateSync(Uint8Array.from(rows))), { Width: n, Height: n, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Colors: 3, Columns: n } }, true)
    }],
    ['Schablone (ImageMask)', doc => imageStream(doc, new Uint8Array(2 * n).fill(0b01010101), { Width: n, Height: n, ImageMask: true })],
    ['ICCBased RGB mit explizitem /Mask', doc => {
      const icc = doc.context.register(doc.context.flateStream(new Uint8Array(4), { N: 3 }))
      const mask = imageStream(doc, new Uint8Array(2 * n).fill(0b11001100), { Width: n, Height: n, ImageMask: true })
      return imageStream(doc, Uint8Array.from({ length: n * n * 3 }, (_, i) => i), { Width: n, Height: n, ColorSpace: doc.context.obj([PDFName.of('ICCBased'), icc]), BitsPerComponent: 8, Mask: mask })
    }],
  ]
  for (const [title, make] of cases) for (const fill of ['black', 'white'] as const) test(`${title}, ${fill === 'black' ? 'schwarz' : 'weiß'}`, async () => {
    const bytes = await page(`0 g ${draw}`, (doc, resources) => setXObjects(doc, resources, { Im: make(doc) }))
    const areas = [{ ...area, fill }], { bytes: out, plans } = await removeUnderAreas(bytes, areas)
    expect(plans).toEqual([{ kind: 'precise', pageId: '0', removed: { glyphs: 0, images: 1, paths: 0, annotations: 0 } }])
    expect(await verified(out, areas)).toEqual([])
  })
  test('unchanged samples of a 16-bit image outside the area', async () => {
    const data = Uint8Array.from({ length: n * n * 6 }, (_, i) => i * 13)
    const bytes = await page(draw, (doc, resources) => setXObjects(doc, resources, { Im: imageStream(doc, data, { Width: n, Height: n, ColorSpace: 'DeviceRGB', BitsPerComponent: 16 }) }))
    const { bytes: out } = await removeUnderAreas(bytes, [area])
    const [before] = await drawnImages(bytes), [after] = await drawnImages(out)
    const wide = (s: typeof before) => ({ ...s, channels: 6 })
    expect(comparePixels(wide(before), wide(after), { x: 72, y: 572, width: 100, height: 100 }, [area]).far).toBe(0)
  })
  const fallbacks: [string, (doc: PDFDocument) => PDFRef][] = [
    ['LZW', doc => imageStream(doc, Uint8Array.of(0x80, 0x0b, 0x60, 0x50, 0x22, 0x0c, 0x0c, 0x85, 0x01), { Width: 2, Height: 2, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'LZWDecode' }, true)],
    ['Separation', doc => imageStream(doc, new Uint8Array(n * n), { Width: n, Height: n, BitsPerComponent: 8, ColorSpace: doc.context.obj([PDFName.of('Separation'), PDFName.of('Gold'), PDFName.of('DeviceCMYK'), doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 0.2, 0.8, 0.1], N: 1 })]) })],
    ['CCITT', doc => imageStream(doc, Uint8Array.of(0, 1, 2, 3), { Width: n, Height: n, ImageMask: true, Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: n } }, true)],
    ['Indexed ohne Platz für die Füllfarbe', doc => imageStream(doc, new Uint8Array(2 * n).fill(0b01100110), { Width: n, Height: n, BitsPerComponent: 1, ColorSpace: doc.context.obj([PDFName.of('Indexed'), PDFName.of('DeviceRGB'), 1, PDFHexString.of('ff000000ff00')]) })],
  ]
  for (const [title, make] of fallbacks) test(`${title}: Rückfall image-filter`, async () => {
    const bytes = await page(draw, (doc, resources) => setXObjects(doc, resources, { Im: make(doc) }))
    expect((await removeUnderAreas(bytes, [area])).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'image-filter' }])
  })
})

// ---------- paths ----------
/** Points outside the areas that are filled differently, by the winding number of the flattened outlines (own reading, both fill rules). */
function sameFill(before: Painted[], after: Painted[], areas: { x: number; y: number; width: number; height: number }[]) {
  const winding = (path: Painted, x: number, y: number) => path.subpaths.reduce((sum, sub) => {
    for (let k = 0; k < sub.length; k++) {
      const [ax, ay] = sub[k], [bx, by] = sub[(k + 1) % sub.length]
      if ((ay <= y) !== (by <= y) && ax + (y - ay) * (bx - ax) / (by - ay) > x) sum += by > ay ? 1 : -1
    }
    return sum
  }, 0)
  const near = (path: Painted, x: number, y: number) => path.subpaths.some(sub => sub.some(([ax, ay], k) => {
    const [bx, by] = sub[(k + 1) % sub.length], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(ax + t * dx - x, ay + t * dy - y) < 0.03
  }))
  const fills = (paths: Painted[]) => paths.filter(p => !/^s$/i.test(p.op)), old = fills(before)
  const filled = (paths: Painted[], x: number, y: number) => paths.some(p => { const w = winding(p, x, y); return p.op.endsWith('*') ? w % 2 !== 0 : w !== 0 })
  const all = old.flatMap(p => p.subpaths.flat()), xs = all.map(p => p[0]), ys = all.map(p => p[1]), found: string[] = [], step = 4.37
  for (let x = Math.min(...xs) - 1; x < Math.max(...xs) + 1; x += step) for (let y = Math.min(...ys) - 1; y < Math.max(...ys) + 1; y += step) {
    if (areas.some(a => x > a.x - 0.1 && x < a.x + a.width + 0.1 && y > a.y - 0.1 && y < a.y + a.height + 0.1) || old.some(p => near(p, x, y))) continue
    if (filled(old, x, y) !== filled(fills(after), x, y)) found.push(`${x}, ${y}`)
  }
  return found
}
describe('R15: a signature as vector curves across the area', () => {
  test('parts in the area are gone, outside unchanged (< 0.05 pt), curves stay curves', async () => {
    const f = await fixture('R15'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas, { paintBars: false })
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 2 } })
    expect(await verified(bytes, f.areas)).toEqual([])
    expect(compareStrokes(await paintedPaths(f.bytes), await paintedPaths(bytes), f.areas)).toEqual([])
    expect((await operators(bytes)).filter(o => o.op === 'c').length).toBeGreaterThanOrEqual(2)
  })
})

describe('R16: a table with lines and filled re cells', () => {
  test('a filled free-form shape across the border is cut at the edge', async () => {
    const f = await fixture('R16'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas, { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    expect(await verified(bytes, f.areas)).toEqual([])
    expect(sameFill(await paintedPaths(f.bytes), await paintedPaths(bytes), f.areas)).toEqual([])
  })
  const table = '0.9 g 72 500 128 20 re f 200 500 200 20 re f\n0 G 0.5 w 72 500 m 400 500 l S 72 520 m 400 520 l S 200 480 m 200 540 l S'
  const areas = [rect(180, 490, 140, 40)]
  test('without it: lines are cut, rectangles split exactly, the verifier finds nothing', async () => {
    const bytes = await page(table), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans).toEqual([{ kind: 'precise', pageId: '0', removed: { glyphs: 0, images: 0, paths: 5, annotations: 0 } }])
    expect(await verified(out, areas)).toEqual([])
    const before = await paintedPaths(bytes), after = await paintedPaths(out)
    expect(compareFills(before, after, areas)).toEqual([])
    expect(compareStrokes(before.filter(p => p.op === 'S'), after.filter(p => p.op === 'S'), areas)).toEqual([])
    expect((await operators(out)).filter(o => o.op === 'h').length).toBe(2)
  })
  test('a shape wholly inside the area is dropped; a fill around the whole area stays as it is', async () => {
    const content = '0.5 g 300 450 m 380 450 l 340 530 l h f 0.8 g 0 0 595 842 re f'
    const bytes = await page(content), inner = [rect(290, 440, 100, 100)], { bytes: out, plans } = await removeUnderAreas(bytes, inner)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 1 } })
    expect(await verified(out, inner)).toEqual([])
    expect((await pageContent(out)).text).toContain('0 0 595 842 re f')
  })
  test('fill and stroke (B) of a cell: the fill is split, the outline cut; a rectangle drawn as m/l/h counts as a rectangle', async () => {
    const bytes = await page('0.9 g 0 G 2 w 72 500 128 20 re B 0.7 g 200 500 m 400 500 l 400 520 l 200 520 l h b'), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 2 } })
    expect(await verified(out, areas)).toEqual([])
    const before = await paintedPaths(bytes), after = await paintedPaths(out)
    expect(compareFills(before, after.filter(p => p.op === 'f'), areas)).toEqual([])
    expect(after.map(p => p.op)).toEqual(['f', 'S', 'f', 'S'])
  })
  test('a clipping rectangle across the area keeps its region outside; the stroke of it is cut', async () => {
    const bytes = await page('q 72 500 328 20 re W S 0.5 g 0 0 595 842 re f Q'), { bytes: out, plans } = await removeUnderAreas(bytes, areas)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 1 } })
    expect(await verified(out, areas)).toEqual([])
    const text = (await pageContent(out)).text
    expect(text).toMatch(/h W n/)
    expect(text).not.toContain('72 500 328 20 re')
  })
  test('a clip wholly inside the area (say, glyph outlines) leaves no trace of its shape', async () => {
    const bytes = await page('q 190.5 500.25 m 200.75 520.125 l 210.375 500.5 l h W n 0 0 595 842 re f Q'), { bytes: out, plans } = await removeUnderAreas(bytes, areas)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 1 } })
    expect(await verified(out, areas)).toEqual([])
    const text = (await pageContent(out)).text
    expect(text).toContain('178.985 488.985 0 0 re W n')
    expect(text).not.toMatch(/190\.5|200\.75|210\.375/)
  })
  test.each(['W', 'W*'])('a free-form clip (%s) across the area keeps its region and its rule outside', async rule => {
    const shape = '150 450 m 250 550 l 350 450 l h 200 460 m 300 460 l 250 540 l h'
    const bytes = await page(`q ${shape} ${rule} n 0 0 595 842 re f Q`), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 2 } })
    expect(await verified(out, areas)).toEqual([])
    const text = (await pageContent(out)).text, clip = text.slice(text.indexOf('q ') + 2, text.indexOf(` ${rule} n`))
    const as = async (outline: string) => paintedPaths(await page(`${outline} ${rule === 'W' ? 'f' : 'f*'}`))
    expect(sameFill(await as(shape), await as(clip), areas)).toEqual([])
  })
  test('a rotated, scaled drawing is cut in device space and written back in its own user space', async () => {
    const bytes = await page('q 1.6 1.2 -1.2 1.6 150 420 cm 1 w 0 0 m 120 0 l S 0 10 m 40 60 80 -40 120 10 c S 40 0 30 30 re S Q'), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 3 } })
    expect(await verified(out, areas)).toEqual([])
    expect(compareStrokes(await paintedPaths(bytes), await paintedPaths(out), areas)).toEqual([])
  })
  test('a dashed line across the area is cut, its pattern goes on where it stood', async () => {
    const bytes = await page('q 2 0 0 2 0 0 cm [3 2] 1 d 36 250 m 200 250 l S Q'), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 1 } })
    expect(await verified(out, areas)).toEqual([])
    // Right of the area the line starts again at 320.015: (320.015 - 72) / 2 user units after its start, on top of the phase of 1.
    expect((await pageContent(out)).text).toContain('q [3 2] 1 d 36 250 m 89.9925 250 l S\n[3 2] 0.0075 d 160.0075 250 m 200 250 l S Q')
  })
  test('the pattern of a dashed line that starts in the area does not tell where', async () => {
    // Starts a whole pattern apart (5 pt) give the same file.
    const [one, two] = await Promise.all([200.25, 240.25].map(async x => (await pageContent((await removeUnderAreas(await page(`[3 2] 0 d ${x} 500 m 500 500 l S`), areas)).bytes)).text))
    expect(one).toBe(two)
  })
  test.each(['s', 'b', 'b*'])('%s closes only the last part of a path', async op => {
    const bytes = await page(`2 w 0.8 g 50 50 m 150 50 l 150 150 l 200 460 m 400 460 l 400 600 l ${op}`), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    expect(await verified(out, areas)).toEqual([])
    const stroke = (await paintedPaths(out)).find(p => p.op === 'S')!, first = stroke.subpaths.find(s => s[0][0] === 50)!
    expect(first).toEqual([[50, 50], [150, 50], [150, 150]])
  })
  test('fill and outline in one with a see-through outline fall back: drawn apart, the fill would show through it', async () => {
    for (const state of [{ CA: 0.5 }, { BM: 'Multiply' }]) {
      const bytes = await page('/G1 gs 20 w 150 450 m 250 550 l 350 450 l b', (doc, resources) => resources.set(PDFName.of('ExtGState'), doc.context.obj({ G1: state as never })))
      expect((await removeUnderAreas(bytes, areas)).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'filled-path-crossing' }])
    }
  })
  test('after a dashed curve or bend that vanishes in the area the pattern starts anew: it would tell how long the hidden way was', async () => {
    for (const path of ['72 500 m 150 600 300 400 400 500 c', '72 500 m 250 500 l 250 700 l', '100 480 200 40 re']) {
      const bytes = await page(`[3 2] 1 d ${path} S`), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
      expect(plans[0].kind, path).toBe('precise')
      expect(await verified(out, areas)).toEqual([])
      expect(compareStrokes(await paintedPaths(bytes), await paintedPaths(out), areas)).toEqual([])
      const phases = [...(await pageContent(out)).text.matchAll(/\[3 2\] (\S+) d \S+ \S+ m/g)].map(m => m[1])
      expect(phases.length).toBeGreaterThan(0)
      expect([...new Set(phases)]).toEqual(['1'])
    }
  })
  test.each(['20 300 m 280 300 l 20 200 m 280 200 l', '20 300 m 280 300 l 20 200 m 280 200 l 20 180 m 280 180 l', '20 295 260 10 re 20 195 260 10 re'])('dashed parts no area touches keep their own pattern: %s', async path => {
    const bytes = await page(`4 w [20 10] 3 d ${path} S`), { bytes: out, plans } = await removeUnderAreas(bytes, [rect(15, 290, 52, 20)], { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    const { text } = await pageContent(out), own = text.search(/\[20 10\] 3 d\s+20 (200 m|195 260)/)
    expect(own).toBeGreaterThan(0)
    expect(text.slice(own + 12)).not.toMatch(/ d /)
  })
  test('a hidden detour of a dashed line leaves no trace in the file', async () => {
    const [short, long] = await Promise.all(['250 520 l 260 500 l', '250 540 l 263 505 l 260 500 l'].map(async way => (await pageContent((await removeUnderAreas(await page(`[3 2] 0 d 72 500 m 240 500 l ${way} 500 500 l S`), [rect(200, 480, 120, 80)])).bytes)).text))
    expect(short).toBe(long)
  })
  test('several dashed parts in one go are cut; where see-through ones could cross, the page becomes an image', async () => {
    const lines = '[3 2] 0 d 72 500 m 500 500 l 250 100 m 250 800 l S', bytes = await page(lines), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    expect(await verified(out, areas)).toEqual([])
    expect(compareStrokes(await paintedPaths(bytes), await paintedPaths(out), areas)).toEqual([])
    const faint = await page(`/G1 gs ${lines}`, (doc, resources) => resources.set(PDFName.of('ExtGState'), doc.context.obj({ G1: { CA: 0.5 } })))
    expect((await removeUnderAreas(faint, areas)).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'filled-path-crossing' }])
  })
  test('filled shapes of any form, with holes, overlaps and curves, look the same outside the areas under both fill rules', async () => {
    const coordinate = fc.integer({ min: 0, max: 120 }).map(v => v + 100.5), point = fc.tuple(coordinate, coordinate)
    const segment = fc.oneof(point.map(p => `${p.join(' ')} l`), fc.tuple(point, point, point).map(c => `${c.flat().join(' ')} c`))
    const outline = fc.tuple(point, fc.array(segment, { minLength: 2, maxLength: 6 })).map(([start, segments]) => `${start.join(' ')} m ${segments.join(' ')} h`)
    const area = fc.tuple(coordinate, coordinate, fc.integer({ min: 5, max: 50 }), fc.integer({ min: 5, max: 50 })).map(([x, y, w, h]) => rect(x + 0.25, y + 0.25, w, h))
    await fc.assert(fc.asyncProperty(fc.array(outline, { minLength: 1, maxLength: 3 }), fc.array(area, { minLength: 1, maxLength: 3 }), fc.constantFrom('f', 'f*'), async (outlines, spots, op) => {
      const bytes = await page(`q 0.8 0.6 -0.6 0.8 100 0 cm ${outlines.join(' ')} ${op} Q`), where = spots.map(a => ({ ...a, x: a.x - 20, y: a.y + 60 }))
      const { bytes: out, plans } = await removeUnderAreas(bytes, where, { paintBars: false })
      expect(plans[0].kind).toBe('precise')
      expect(await verified(out, where)).toEqual([])
      expect(sameFill(await paintedPaths(bytes), await paintedPaths(out), where)).toEqual([])
    }), { numRuns: 60 })
  }, 30_000)
})

// ---------- shared resources and forms (review of T26.3) ----------
describe('copies never leave the original reachable', () => {
  const area = rect(100, 100, 50, 50)
  const pixels = Uint8Array.from({ length: 16 * 16 }, (_, i) => (i * 29) & 255)
  /** Is there a stream whose decoded data equals `data`? */
  const hasStream = async (bytes: Uint8Array, data: Uint8Array) => {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    return doc.context.enumerateIndirectObjects().some(([, o]) => {
      if (!(o instanceof PDFRawStream)) return false
      const decoded = decodeStream(o).bytes
      return decoded.length === data.length && decoded.every((b, i) => b === data[i])
    })
  }
  test('two pages sharing one resource dictionary: the image under the area would stay reachable from page 2, fallback', async () => {
    const doc = await PDFDocument.create(), image = imageStream(doc, pixels, { Width: 16, Height: 16, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })
    const shared = doc.context.register(doc.context.obj({ XObject: { Im1: image } }))
    for (const content of ['q 100 0 0 100 80 80 cm /Im1 Do Q', '']) {
      const p = doc.addPage([595, 842]); p.node.set(PDFName.of('Resources'), shared); p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)))
    }
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
    expect((await removeUnderAreas(bytes, [area])).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'shared-object' }])
  })
  test('resources inherited from the page tree: fallback', async () => {
    const doc = await PDFDocument.create(), image = imageStream(doc, pixels, { Width: 16, Height: 16, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })
    const p = doc.addPage([595, 842]); p.node.delete(PDFName.of('Resources'))
    doc.catalog.Pages().set(PDFName.of('Resources'), doc.context.obj({ XObject: { Im1: image } }))
    p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream('q 100 0 0 100 80 80 cm /Im1 Do Q')))
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
    expect((await removeUnderAreas(bytes, [area])).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'shared-object' }])
  })
  test('a form without resources of its own: the original form and image are gone, an image it still draws outside stays', async () => {
    const formText = 'q 100 0 0 100 80 80 cm /Im1 Do Q q 50 0 0 50 400 400 cm /Im2 Do Q 123.25 120.5 m 140.75 130.125 l S'
    const bytes = await page('/Fm1 Do', (doc, resources) => {
      const im1 = imageStream(doc, pixels, { Width: 16, Height: 16, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })
      const im2 = imageStream(doc, pixels.map(v => 255 - v), { Width: 16, Height: 16, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })
      const form = doc.context.flateStream(formText, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842] })
      setXObjects(doc, resources, { Fm1: doc.context.register(form), Im1: im1, Im2: im2 })
    })
    const { bytes: out, plans } = await removeUnderAreas(bytes, [area])
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { images: 1, paths: 1 } })
    expect(await verified(out, [area])).toEqual([])
    expect(await hasStream(out, Uint8Array.from(formText, c => c.charCodeAt(0)))).toBe(false)
    expect(await hasStream(out, pixels)).toBe(false)
    expect(await hasStream(out, pixels.map(v => 255 - v))).toBe(true)
  })
  test('a form inherits the dash of where it is drawn: a dashed line in it keeps its pattern', async () => {
    const bytes = await page('[3 3] 0 d /Fm1 Do', (doc, resources) => setXObjects(doc, resources, { Fm1: doc.context.register(doc.context.flateStream('0 120 m 400 120 l S', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842] })) }))
    const { bytes: out, plans } = await removeUnderAreas(bytes, [area])
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 1 } })
    expect(await verified(out, [area])).toEqual([])
    const doc = await PDFDocument.load(out, { updateMetadata: false })
    const forms = doc.context.enumerateIndirectObjects().flatMap(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Form' ? [Buffer.from(decodeStream(o).bytes).toString('latin1')] : [])
    expect(forms).toEqual([expect.stringContaining('[3 3] 0.015 d 150.015 120 m 400 120 l S')])
  })
  test('a form inherits the text state: glyphs spaced by an outer Tc are removed where they really stand', async () => {
    const doc = await PDFDocument.create(), font = await doc.embedFont('Helvetica'), p = doc.addPage([595, 842])
    const form = doc.context.register(doc.context.flateStream('BT /F1 12 Tf 48 110 Td (xxxx) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595, 842], Resources: { Font: { F1: font.ref } } }))
    p.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Fm1: form } }))
    p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream('BT 30 Tc ET /Fm1 Do')))
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), { bytes: out, plans } = await removeUnderAreas(bytes, [area])
    // With the inherited Tc the boxes are 84..120 and 120..156 (in the area); without it all four would stand left of it.
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { glyphs: 2 } })
    expect(await verified(out, [area])).toEqual([])
  })
  test('a device-aligned square under a rotated matrix is split exactly', async () => {
    const square = 'q 0.7071068 0.7071068 -0.7071068 0.7071068 0 0 cm 200 0 m 300 -100 l 400 0 l 300 100 l h f Q', areas = [rect(130, 150, 30, 30)]
    const bytes = await page(square), { bytes: out, plans } = await removeUnderAreas(bytes, areas, { paintBars: false })
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { paths: 1 } })
    expect(await verified(out, areas)).toEqual([])
    expect(compareFills(await paintedPaths(bytes), await paintedPaths(out), areas)).toEqual([])
  })
})

test('a file with XFA form data is refused as a whole: the field values live outside the pages', async () => {
  const f = await fixture('R18'), doc = await PDFDocument.load(f.bytes, { updateMetadata: false })
  doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).set(PDFName.of('XFA'), doc.context.register(doc.context.flateStream('<xdp:xdp/>')))
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
  await expect(removeUnderAreas(bytes, f.areas)).rejects.toThrow(/XFA/)
})

// ---------- annotations ----------
describe('R18: link, note and form field in the area; a field outside', () => {
  test('the three are removed (the field flattened first), the field outside stays a field', async () => {
    const f = await fixture('R18'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { annotations: 3 } })
    expect(await verified(bytes, f.areas, f.canaries.texts)).toEqual([])
    const doc = await PDFDocument.load(bytes, { updateMetadata: false }), form = doc.getForm()
    expect(form.getFields().map(x => x.getName())).toEqual(['aussen'])
    expect(form.getTextField('aussen').getText()).toBe('Bleibt')
    const annots = doc.getPage(0).node.Annots()!.asArray().map(r => doc.context.lookup(r) as PDFDict)
    expect(annots.map(a => a.get(PDFName.of('Subtype'))!.toString())).toEqual(['/Widget'])
  })
  test('a field across the border is flattened: its text outside the area stays on the page', async () => {
    const doc = await PDFDocument.create(), p = doc.addPage([595, 842]), field = doc.getForm().createTextField('quer')
    field.setText('Links Rechts'); field.addToPage(p, { x: 72, y: 580, width: 200, height: 24 })
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), areas = [rect(150, 570, 200, 50)]
    const { bytes: out, plans } = await removeUnderAreas(bytes, areas)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { annotations: 1 } })
    expect(await verified(out, areas, ['Rechts'])).toEqual([])
    const text = words(await pdfjsText(out, 0))
    expect(text).toContain('Links')
    expect(text).not.toContain('Rechts')
    const after = await PDFDocument.load(out, { updateMetadata: false })
    expect(after.getForm().getFields()).toEqual([])
  })
  test('a popup goes with its note; a reply outside loses the reference to it; the structure tree loses the OBJR', async () => {
    const bytes = await page('')
    const doc = await PDFDocument.load(bytes, { updateMetadata: false }), p = doc.getPage(0)
    const note = doc.context.nextRef(), popup = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [300, 300, 400, 400], Parent: note }))
    doc.context.assign(note, doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [72, 650, 92, 670], Contents: PDFString.of('Notiz Geheim'), Popup: popup, StructParent: 0 }))
    const reply = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [72, 300, 92, 320], Contents: PDFString.of('Antwort'), IRT: note }))
    for (const a of [note, popup, reply]) p.node.addAnnot(a)
    const root = doc.context.nextRef(), annotElem = doc.context.register(doc.context.obj({ Type: 'StructElem', S: 'Annot', P: root, Pg: p.ref, Alt: PDFString.of('Notiz Geheim'), K: doc.context.obj({ Type: 'OBJR', Obj: note, Pg: p.ref }) }))
    doc.context.assign(root, doc.context.obj({ Type: 'StructTreeRoot', K: [annotElem], ParentTree: { Nums: [0, annotElem] } }))
    doc.catalog.set(PDFName.of('StructTreeRoot'), root)
    const input = new Uint8Array(await doc.save({ useObjectStreams: false })), areas = [rect(60, 640, 50, 40)]
    const { bytes: out, plans } = await removeUnderAreas(input, areas)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { annotations: 1 } })
    expect(await verified(out, areas, ['Notiz Geheim'])).toEqual([])
    const after = await PDFDocument.load(out, { updateMetadata: false })
    const kept = after.getPage(0).node.Annots()!.asArray().map(r => after.context.lookup(r) as PDFDict)
    expect(kept.map(a => (a.lookup(PDFName.of('Contents')) as PDFString).decodeText())).toEqual(['Antwort'])
    expect(kept[0].has(PDFName.of('IRT'))).toBe(false)
  })
  test('a field whose appearance viewers rebuild (NeedAppearances) cannot be flattened faithfully: fallback', async () => {
    const f = await fixture('R18'), doc = await PDFDocument.load(f.bytes, { updateMetadata: false })
    doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).set(PDFName.of('NeedAppearances'), doc.context.obj(true))
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
    expect((await removeUnderAreas(bytes, f.areas)).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'annotation-appearance' }])
  })
  test('a field with one widget inside and one outside would keep its value: fallback', async () => {
    const doc = await PDFDocument.create(), p = doc.addPage([595, 842]), field = doc.getForm().createTextField('doppelt')
    field.setText('Geheim'); field.addToPage(p, { x: 72, y: 580, width: 200, height: 24 }); field.addToPage(p, { x: 72, y: 300, width: 200, height: 24 })
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
    expect((await removeUnderAreas(bytes, [rect(60, 570, 230, 40)])).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'annotation-appearance' }])
  })
  /** One field shown in two places (the I-9 repeats „Document Title 1“ on its supplement), with a tooltip. */
  const twice = async (pagesOf: 1 | 2, key?: string) => {
    const doc = await PDFDocument.create(), first = doc.addPage([595, 842]), second = pagesOf === 2 ? doc.addPage([595, 842]) : first, field = doc.getForm().createTextField('doppelt')
    field.addToPage(first, { x: 72, y: 580, width: 200, height: 24 }); field.addToPage(second, { x: 72, y: 300, width: 200, height: 24 })
    field.acroField.dict.set(PDFName.of('TU'), PDFString.of('Titel des Dokuments'))
    if (key) field.acroField.dict.set(PDFName.of(key), key === 'AA' ? doc.context.obj({ K: { S: 'JavaScript', JS: PDFString.of('1') } }) : PDFString.of('Geheim'))
    return new Uint8Array(await doc.save({ useObjectStreams: false }))
  }
  test('an empty field shown twice: the widget inside goes, the other stays a working field', async () => {
    const areas = [rect(60, 570, 230, 40)], { bytes: out, plans } = await removeUnderAreas(await twice(1), areas)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { annotations: 1 } })
    const after = await PDFDocument.load(out, { updateMetadata: false }), field = after.getForm().getTextField('doppelt')
    expect(field.acroField.getWidgets().map(w => Math.round(w.getRectangle().y))).toEqual([300])
    expect(after.getPage(0).node.Annots()!.size()).toBe(1)
    field.setText('geht noch')
    expect(field.getText()).toBe('geht noch')
  })
  test.each(['DV', 'RV', 'AA'])('an empty field shown twice that holds more (/%s): fallback', async key => {
    expect((await removeUnderAreas(await twice(1, key), [rect(60, 570, 230, 40)])).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'annotation-appearance' }])
  })
  test('an empty field shown twice whose text only one widget holds (appearance, comment, caption): fallback', async () => {
    for (const change of [
      (doc: PDFDocument, widget: PDFDict) => widget.set(PDFName.of('AP'), doc.context.obj({ N: doc.context.register(doc.context.stream('BT /Helv 12 Tf 2 6 Td (Geheim) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 24] })) })),
      (_: PDFDocument, widget: PDFDict) => widget.set(PDFName.of('Contents'), PDFString.of('Geheim')),
      (doc: PDFDocument, widget: PDFDict) => widget.set(PDFName.of('MK'), doc.context.obj({ CA: PDFString.of('Geheim') })),
    ]) {
      const doc = await PDFDocument.load(await twice(1), { updateMetadata: false })
      change(doc, doc.getForm().getTextField('doppelt').acroField.getWidgets()[1].dict)
      const bytes = new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
      expect((await removeUnderAreas(bytes, [rect(60, 570, 230, 40)])).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'annotation-appearance' }])
    }
  })
  test.each(['one field', 'two fields', 'two tick boxes'])('empty fields that look alike, byte for byte: the one inside goes, the redaction is not refused (%s)', async kind => {
    const doc = await PDFDocument.create(), p = doc.addPage([595, 842]), form = doc.getForm(), at = (y: number) => ({ x: 72, y, width: 200, height: 24 })
    if (kind === 'one field') { const field = form.createTextField('a'); field.addToPage(p, at(580)); field.addToPage(p, at(300)) }
    else if (kind === 'two fields') { form.createTextField('a').addToPage(p, at(580)); form.createTextField('b').addToPage(p, at(300)) }
    else { form.createCheckBox('a').addToPage(p, at(580)); form.createCheckBox('b').addToPage(p, at(300)) }
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), pages = await inspectPages(bytes, 'x')
    const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'm', pageId: pages[0].id, x: 60, y: 570, width: 230, height: 40, fill: 'black' }] } as never, nodeEnv())
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    const after = (await PDFDocument.load(new Uint8Array(result.source.bytes), { updateMetadata: false })).getForm().getFields()
    expect(after.flatMap(field => field.acroField.getWidgets()).map(w => Math.round(w.getRectangle().y / 10) * 10)).toEqual([300])
  })
  test('an empty field whose widgets on two pages both go leaves nothing behind, not even its tooltip', async () => {
    const areas = [rect(60, 570, 230, 40), { ...rect(60, 290, 230, 40), pageIndex: 1 }], { bytes: out, plans } = await removeUnderAreas(await twice(2), areas)
    expect(plans.map(p => p.kind)).toEqual(['precise', 'precise'])
    expect((await PDFDocument.load(out, { updateMetadata: false })).getForm().getFields()).toEqual([])
    expect(Buffer.from(out).toString('latin1')).not.toContain('Titel des Dokuments')
  })
  test.each(['V', 'DV', 'TU'])('a value (/%s) two levels up, kept alive by a sibling outside the area, would stay in the file: fallback (Gemini review 12)', async key => {
    const doc = await PDFDocument.create(), p = doc.addPage([595, 842]), form = doc.getForm()
    const inside = form.createTextField('person.name'), outside = form.createTextField('person.ort')
    inside.addToPage(p, { x: 72, y: 580, width: 200, height: 24 }); outside.setText('Stuttgart'); outside.addToPage(p, { x: 72, y: 300, width: 200, height: 24 })
    form.getField('person.name').acroField.getParent()!.dict.set(PDFName.of(key), PDFString.of('Erika Geheim'))
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
    expect((await removeUnderAreas(bytes, [rect(60, 570, 230, 40)])).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'annotation-appearance' }])
  })
  test('a parent that only names its fields does not force the image: the field inside goes, the sibling stays', async () => {
    const doc = await PDFDocument.create(), p = doc.addPage([595, 842]), form = doc.getForm()
    const inside = form.createTextField('person.name'), outside = form.createTextField('person.ort')
    inside.setText('Erika'); inside.addToPage(p, { x: 72, y: 580, width: 200, height: 24 }); outside.setText('Stuttgart'); outside.addToPage(p, { x: 72, y: 300, width: 200, height: 24 })
    // Forms made from XFA carry an empty value at their root: it says nothing.
    form.getField('person.name').acroField.getParent()!.dict.set(PDFName.of('V'), PDFString.of(''))
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false }))
    const { plans, bytes: out } = await removeUnderAreas(bytes, [rect(60, 570, 230, 40)])
    expect(plans[0].kind).toBe('precise')
    expect((await PDFDocument.load(out, { updateMetadata: false })).getForm().getFields().map(f => f.getName())).toEqual(['person.ort'])
  })
})

// ---------- structure ----------
test('R20: outline titles and document info carry the text: the verifier finds it until the secure composition drops them', async () => {
  const f = await fixture('R20'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
  expect(plans[0].kind).toBe('precise')
  const raw = await verifyRedaction(await cleaned(bytes), f.areas, f.canaries)
  expect(new Set(raw.findings.map(x => x.kind))).toEqual(new Set(['canary']))
  const composed = await composePages(bytes, [], await inspectPages(bytes, 'r20'), { secure: true })
  expect(await verified(new Uint8Array(composed), f.areas, f.canaries.texts)).toEqual([])
})

test('R21: the embedded page thumbnail is gone', async () => {
  const f = await fixture('R21'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
  expect(plans[0].kind).toBe('precise')
  expect(await verified(bytes, f.areas, f.canaries.texts)).toEqual([])
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(doc.getPage(0).node.has(PDFName.of('Thumb'))).toBe(false)
})

describe('an image written into the page content (BI … EI)', () => {
  test('R12: it is redacted like any other image', async () => {
    const f = await fixture('R12'), { plans, bytes } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { images: 1 } })
    expect(await verified(bytes, f.areas, f.canaries.texts)).toEqual([])
    expect((await operators(bytes)).some(o => o.op === 'BI')).toBe(false)
  })
  test('short names, a named colour space and raw data: pixels outside stay, the image next to it stays as written', async () => {
    const pixels = Uint8Array.from({ length: 16 * 16 }, (_, i) => (i * 29) % 200 + 40), raw = Array.from(pixels, b => String.fromCharCode(b)).join('')
    const inline = (at: string, cs: string) => `q 160 0 0 160 ${at} cm BI /W 16 /H 16 /BPC 8 /CS ${cs} ID ${raw} EI Q`
    const bytes = await page(`${inline('100 100', '/Mein')} ${inline('100 500', '/G')}`, (doc, resources) => resources.set(PDFName.of('ColorSpace'), doc.context.obj({ Mein: ['CalGray', { WhitePoint: [0.95, 1, 1.09] }] })))
    const spot = [rect(120, 120, 30, 20)], { bytes: out, plans } = await removeUnderAreas(bytes, spot)
    expect(plans[0]).toMatchObject({ kind: 'precise', removed: { images: 1 } })
    expect(await verified(out, spot)).toEqual([])
    const [image] = await drawnImages(out)
    expect(comparePixels({ ...image, data: pixels }, image, { x: 100, y: 100, width: 160, height: 160 }, spot, 10.1)).toMatchObject({ far: 0 })
    expect(image.data[0]).toBe(pixels[0])
    expect((await operators(out)).filter(o => o.op === 'BI')).toHaveLength(1)
  })
})

describe('gradients under an area', () => {
  const spot = [rect(180, 490, 140, 40)]
  const shading = { ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 595, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 } }
  const withShading = (content: string, state: Record<string, unknown> = { ca: 1 }) => page(content, (doc, resources) => {
    resources.set(PDFName.of('Shading'), doc.context.obj({ Sh1: shading }))
    resources.set(PDFName.of('Pattern'), doc.context.obj({ P1: { PatternType: 2, Shading: shading } }))
    resources.set(PDFName.of('ExtGState'), doc.context.obj({ G1: state as never }))
  })
  test('a page background painted with sh goes around the area, in pieces that overlap', async () => {
    const bytes = await withShading('q 0 0 595 842 re W n /Sh1 sh Q'), { bytes: out, plans } = await removeUnderAreas(bytes, spot, { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    expect(await verified(out, spot)).toEqual([])
    expect((await operators(out)).filter(o => o.op === 'sh')).toHaveLength(4)
  })
  test('a shape filled with a gradient keeps its look outside; its outline is cut', async () => {
    const bytes = await withShading('/Pattern cs /P1 scn 100 400 m 400 400 l 250 700 l b'), { bytes: out, plans } = await removeUnderAreas(bytes, spot, { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    expect(await verified(out, spot)).toEqual([])
    const before = await paintedPaths(bytes), after = await paintedPaths(out)
    expect(sameFill(before, after, spot)).toEqual([])
    expect(after.map(p => p.op).at(-1)).toBe('S')
  })
  test('R17: a gradient in a clip and a gradient fill are both cut', async () => {
    const f = await fixture('R17'), { bytes, plans } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans[0].kind).toBe('precise')
    expect(await verified(bytes, f.areas, f.canaries.texts)).toEqual([])
  })
  test('only simple gradients are cut: a mesh or a table of samples that goes up and down is a picture of its own and would stay in the file whole', async () => {
    const simple = shading.Function, stripes = { FunctionType: 3, Domain: [0, 1], Functions: Array(40).fill(simple), Bounds: Array.from({ length: 39 }, (_, i) => (i + 1) / 40), Encode: Array(80).fill(0) }
    const kinds: [string, (doc: PDFDocument) => unknown][] = [
      ['mesh', doc => doc.context.register(doc.context.flateStream(new Uint8Array(30), { ShadingType: 4, ColorSpace: 'DeviceGray', BitsPerCoordinate: 8, BitsPerComponent: 8, BitsPerFlag: 8, Decode: [0, 255, 0, 255, 0, 1] }))],
      ['function', doc => doc.context.obj({ ShadingType: 1, ColorSpace: 'DeviceGray', Function: doc.context.register(doc.context.flateStream(new Uint8Array(16), { FunctionType: 0, Domain: [0, 1, 0, 1], Range: [0, 1], Size: [4, 4], BitsPerSample: 8 })) })],
      ['samples', doc => doc.context.obj({ ...shading, Function: doc.context.register(doc.context.flateStream(Uint8Array.from({ length: 16 }, (_, n) => n % 2 * 255), { FunctionType: 0, Domain: [0, 1], Range: [0, 1], Size: [16], BitsPerSample: 8 })) })],
      ['more data than samples', doc => doc.context.obj({ ...shading, Function: doc.context.register(doc.context.flateStream(new Uint8Array(17), { FunctionType: 0, Domain: [0, 1], Range: [0, 1], Size: [16], BitsPerSample: 8 })) })],
      ['stripes', doc => doc.context.obj({ ...shading, Function: stripes as never })],
    ]
    for (const [name, make] of kinds) for (const content of ['0 0 595 842 re W n /Sh1 sh', '/Pattern cs /P1 scn 0 0 595 842 re f']) {
      const bytes = await page(content, (doc, resources) => {
        const own = make(doc) as PDFDict
        resources.set(PDFName.of('Shading'), doc.context.obj({ Sh1: own })); resources.set(PDFName.of('Pattern'), doc.context.obj({ P1: { PatternType: 2, Shading: own } }))
      })
      expect((await removeUnderAreas(bytes, spot)).plans, name).toEqual([{ kind: 'raster', pageId: '0', reason: 'pattern-or-shading' }])
    }
  })
  /** Every place where the picture changed, outside the area (and a pixel around it). */
  const changed = async (one: Uint8Array, two: Uint8Array) => {
    const [a, b] = await Promise.all([one, two].map(async bytes => {
      const view = await openView(bytes, 72), image = await loadImage(Buffer.from((await view.rasterize(0, [])).png)), context = createCanvas(595, 842).getContext('2d')
      await view.destroy(); context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, 595, 842).data
    }))
    const places: string[] = []
    for (let n = 0; n < a.length; n += 4) { const x = n / 4 % 595, y = 842 - Math.floor(n / 4 / 595); if (Math.abs(a[n] - b[n]) > 6 && !(x > 177 && x < 323 && y > 487 && y < 533)) places.push(`${x} ${y}`) }
    return places
  }
  test.each([['upright', ''], ['turned and scaled', '.4 .3 -.3 .4 300 100 cm '], ['in a form', 'form']])('a gradient without a clip fills the page around the area (%s)', async (_, matrix) => {
    const bytes = matrix === 'form' ? await page('/Fm1 Do', (doc, resources) => setXObjects(doc, resources, { Fm1: doc.context.register(doc.context.flateStream('/Sh1 sh', { Type: 'XObject', Subtype: 'Form', BBox: [100, 100, 500, 700], Resources: { Shading: { Sh1: shading } } })) })) : await withShading(`${matrix}/Sh1 sh`)
    const { bytes: out, plans } = await removeUnderAreas(bytes, spot, { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    expect(await verified(out, spot)).toEqual([])
    expect(await changed(bytes, out)).toEqual([])
  })
  test.each([[1, 8], [3, 8], [3, 16]])('a gradient from a table of samples is cut when it runs like one (%i colours, %i bits)', async (colours, bits) => {
    const samples = Uint8Array.from({ length: 512 * colours * bits / 8 }, (_, n) => { const at = Math.floor(n * 8 / bits / colours); return bits === 16 && n % 2 ? 0 : Math.floor(Math.abs(at - 200) / 2) })
    const bytes = await page('0 0 595 842 re W n /Sh1 sh', (doc, resources) => resources.set(PDFName.of('Shading'), doc.context.obj({ Sh1: { ...shading, ColorSpace: colours === 1 ? 'DeviceGray' : 'DeviceRGB',
      Function: doc.context.register(doc.context.flateStream(samples, { FunctionType: 0, Domain: [0, 1], Range: Array.from({ length: colours }, () => [0, 1]).flat(), Size: [512], BitsPerSample: bits })) } })))
    const { bytes: out, plans } = await removeUnderAreas(bytes, spot, { paintBars: false })
    expect(plans[0].kind).toBe('precise')
    expect(await verified(out, spot)).toEqual([])
    expect(await changed(bytes, out)).toEqual([])
  })
  test('see-through or blended gradients fall back: overlapping pieces would show', async () => {
    for (const state of [{ ca: 0.5 }, { BM: 'Multiply' }])
      expect((await removeUnderAreas(await withShading('/G1 gs 0 0 595 842 re W n /Sh1 sh', state), spot)).plans).toEqual([{ kind: 'raster', pageId: '0', reason: 'pattern-or-shading' }])
  })
})

test('the text an artifact repeats (/Contents of a footer) goes with the footer under the area', async () => {
  const doc = await PDFDocument.create(), font = await doc.embedFont('Helvetica'), p = doc.addPage([595, 842])
  p.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F1: font.ref } }))
  p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream('/Artifact <</Type /Pagination /Contents (Geheim)>> BDC BT /F1 12 Tf 72 100 Td (Geheim) Tj ET EMC')))
  const spot = [rect(60, 90, 100, 30)], { bytes, plans } = await removeUnderAreas(new Uint8Array(await doc.save({ useObjectStreams: false })), spot)
  expect(plans[0].kind).toBe('precise')
  expect(await verified(bytes, spot, ['Geheim'])).toEqual([])
})

describe('what stays a fallback', () => {
  const cases: [string, FallbackReason][] = [['R14', 'image-filter']]
  for (const [id, reason] of cases) test(`${id}: ${reason}`, async () => {
    const f = await fixture(id), { plans, bytes } = await removeUnderAreas(f.bytes, f.areas)
    expect(plans).toEqual([{ kind: 'raster', pageId: '0', reason }])
    expect(bytes).toEqual(f.bytes)
  })
})

// ---------- the checks above find a deliberate residue ----------
describe('the comparisons used above report a deliberate residue', () => {
  test('a curve moved by 0.1 pt and a piece left in the area', async () => {
    const f = await fixture('R15'), { bytes } = await removeUnderAreas(f.bytes, f.areas, { paintBars: false })
    const before = await paintedPaths(f.bytes), after = await paintedPaths(bytes)
    const moved = after.map(p => ({ ...p, subpaths: p.subpaths.map(s => s.map(([x, y]) => [x, y + 0.1] as [number, number])) }))
    expect(compareStrokes(before, moved, f.areas).join()).toMatch(/fehlt/)
    expect(compareStrokes(before, before, f.areas).join()).toMatch(/im Bereich/)
  })
  test('a missing rectangle piece and a fill left in the area', async () => {
    const bytes = await page('0.9 g 72 500 128 20 re f'), areas = [rect(180, 490, 140, 40)]
    const before = await paintedPaths(bytes)
    expect(compareFills(before, [], areas).join()).toMatch(/fehlt|keine/)
    expect(compareFills(before, before, areas).join()).toMatch(/im Bereich/)
  })
  test('a pixel changed far from the area', async () => {
    const f = await fixture('R8'), [before] = await drawnImages(f.bytes)
    const after = { ...before, data: before.data.slice() }
    after.data[0] ^= 1
    expect(comparePixels(before, after, { x: 0, y: 0, width: 595, height: 842 }, f.areas).far).toBe(1)
  })
  test('the verifier reports an image pixel the remover was not told to change', async () => {
    const f = await fixture('R13'), { bytes } = await removeUnderAreas(f.bytes, f.areas.slice(1))
    const kinds = (await verifyRedaction(bytes, f.areas, f.canaries)).findings.map(x => x.kind)
    expect(kinds).toEqual(['image'])
  })
  test('the verifier reports a path piece and an annotation the remover was not told to remove', async () => {
    const f = await fixture('R15'), { bytes } = await removeUnderAreas(f.bytes, [{ ...f.areas[0], y: 100 }])
    expect((await verifyRedaction(bytes, f.areas, f.canaries)).findings.map(x => x.kind)).toEqual(['path', 'path'])
    const r18 = await fixture('R18'), { bytes: kept } = await removeUnderAreas(r18.bytes, [r18.areas[1]])
    expect((await verifyRedaction(kept, r18.areas, { texts: [] })).findings.map(x => x.kind)).toEqual(['annotation', 'annotation'])
  })
})

