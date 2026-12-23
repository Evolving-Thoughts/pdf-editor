// Scans in fax and JBIG2 encoding: an area blackens their pixels, the rest of the page stays as it is.
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, type PDFObject } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv, openView } from './redactionEnv'
import { createCanvas, loadImage } from '@napi-rs/canvas'

const WIDTH = 64, HEIGHT = 64
/** Fax data (group 4): 64 × 64 pixels, white but for a black square from 16 to 48 both ways. */
function fax(): Uint8Array {
  const blank = '1', rows = Array.from({ length: HEIGHT }, (_, y) => y < 16 || y > 48 ? blank : y === 16 ? `001${'101010'}${'000001101010'}1` : y === 48 ? '00011' : '111')
  const bits = `${rows.join('')}000000000001000000000001`
  return Uint8Array.from({ length: Math.ceil(bits.length / 8) }, (_, n) => parseInt(bits.slice(n * 8, n * 8 + 8).padEnd(8, '0'), 2))
}
/** The same picture as JBIG2: a page and one region of it, which holds fax data. */
function jbig2(): Uint8Array {
  const four = (n: number) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], data = [...fax()]
  const page = [...four(WIDTH), ...four(HEIGHT), ...four(0), ...four(0), 0, 0, 0], region = [...four(WIDTH), ...four(HEIGHT), ...four(0), ...four(0), 0, 1, ...data]
  return Uint8Array.from([...four(0), 48, 0, 1, ...four(page.length), ...page, ...four(1), 38, 0, 1, ...four(region.length), ...region])
}
const n = PDFName.of
async function file(filter: string, data: Uint8Array, extra: Record<string, unknown> = {}, pages = 1) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const dict = doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: WIDTH, Height: HEIGHT, BitsPerComponent: 1, ColorSpace: 'DeviceGray', Filter: filter, ...extra } as never) as never
  const scan = doc.context.register(PDFRawStream.of(dict, data))
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([200, 200])
    page.node.setXObject(n('Scan'), scan); page.node.setFontDictionary(n('F'), font.ref)
    page.node.set(n('Contents'), doc.context.register(doc.context.stream('q 128 0 0 128 20 20 cm /Scan Do Q BT /F 12 Tf 20 170 Td (Bleibt Text) Tj ET')) as PDFObject)
  }
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
/** Whether the page is dark at these places (points from the bottom left). */
async function dark(bytes: Uint8Array, places: readonly (readonly [number, number])[], index = 0) {
  const view = await openView(bytes, 72), image = await loadImage(Buffer.from((await view.rasterize(index, [])).png)), canvas = createCanvas(200, 200), context = canvas.getContext('2d')
  await view.destroy(); context.drawImage(image, 0, 0)
  return places.map(([x, y]) => context.getImageData(x, 200 - y, 1, 1).data[0] < 128)
}
const PLACES = [[60, 60], [100, 100], [30, 30], [140, 140]] as const
const fill = 'white' as const

describe.each([
  ['fax', 'CCITTFaxDecode', fax, { DecodeParms: { K: -1, Columns: WIDTH, Rows: HEIGHT } }],
  ['fax, black as 1', 'CCITTFaxDecode', fax, { DecodeParms: { K: -1, Columns: WIDTH, BlackIs1: true }, Decode: [1, 0] }],
  ['JBIG2', 'JBIG2Decode', jbig2, {}],
])('a scan in %s', (_, filter, data, extra) => {
  it('loses what lies under the area, and nothing else', async () => {
    const bytes = await file(filter, data(), extra), pages = await inspectPages(bytes, 'original')
    expect(await dark(bytes, PLACES)).toEqual([true, true, false, false])
    const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, x: 54, y: 54, width: 20, height: 20, fill }] } as never, nodeEnv())
    expect(result.plans[0].kind).toBe('precise')
    const out = new Uint8Array(result.source.bytes)
    expect(await dark(out, PLACES)).toEqual([false, true, false, false])
    const doc = await PDFDocument.load(out)
    expect(doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && Buffer.from(o.contents).includes(Buffer.from(fax())))).toEqual([])
  })
  it('loses it on every page that shows it, or the original would stay in the file (ADR-005)', async () => {
    const bytes = await file(filter, data(), extra, 2), pages = await inspectPages(bytes, 'original')
    const run = prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, x: 54, y: 54, width: 20, height: 20, fill }] } as never, nodeEnv())
    const out = new Uint8Array((await run).source.bytes)
    expect(await dark(out, PLACES)).toEqual([false, true, false, false])
    expect(await dark(out, PLACES, 1)).toEqual([false, true, false, false])
  })
})
it('a black area where the scan is black already is no original left behind', async () => {
  const bytes = await file('CCITTFaxDecode', fax(), { DecodeParms: { K: -1, Columns: WIDTH } }), pages = await inspectPages(bytes, 'original')
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, x: 70, y: 70, width: 20, height: 20, fill: 'black' }] } as never, nodeEnv())
  expect(result.plans[0].kind).toBe('precise')
  expect(await dark(new Uint8Array(result.source.bytes), PLACES)).toEqual([true, true, false, false])
})
it('damaged fax data makes the page an image, as before', async () => {
  const bytes = await file('CCITTFaxDecode', fax(), { DecodeParms: { K: -1, Columns: 1728 } }), pages = await inspectPages(bytes, 'original')
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, x: 54, y: 54, width: 20, height: 20, fill }] } as never, nodeEnv())
  expect(result.plans[0]).toMatchObject({ kind: 'raster', reason: 'image-filter' })
})

it.each([['fax', 'CCITTFaxDecode', fax, { DecodeParms: { K: -1, Columns: WIDTH, Rows: HEIGHT } }], ['JBIG2', 'JBIG2Decode', jbig2, {}]] as const)('a second object with the same scan (%s) does not carry the original out of the file', async (_, filter, data, extra) => {
  const doc = await PDFDocument.load(await file(filter, data(), extra, 2)), second = doc.getPage(1), objects = second.node.normalizedEntries().XObject
  const scan = objects.lookup(n('Scan')) as PDFRawStream
  objects.set(n('Scan'), doc.context.register(PDFRawStream.of(scan.dict.clone(), scan.contents)))
  second.node.set(n('Contents'), doc.context.register(doc.context.stream('q 0 0 50 200 re W n q 128 0 0 128 20 20 cm /Scan Do Q Q')))
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), pages = await inspectPages(bytes, 'original')
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, x: 60, y: 60, width: 30, height: 30, fill }] } as never, nodeEnv())
  expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
  // Both pages show one image now, and it has lost the place, also where the clip of the second page hides it.
  const streams = (await PDFDocument.load(new Uint8Array(result.source.bytes))).context.enumerateIndirectObjects().flatMap(([, o]) => o instanceof PDFRawStream ? [o] : [])
  expect(streams.filter(o => o.dict.get(n('Width'))?.toString() === String(WIDTH))).toHaveLength(1)
  expect(streams.filter(o => Buffer.from(o.contents).includes(Buffer.from(fax())))).toEqual([])
  expect((await dark(new Uint8Array(result.source.bytes), PLACES))[1]).toBe(true)
  expect(await dark(new Uint8Array(result.source.bytes), [[70, 70]])).toEqual([false])
})

it.each<[string, Record<string, unknown>, string]>([
  ['black and white the other way round', { DecodeParms: { K: -1, Columns: WIDTH, Rows: HEIGHT, BlackIs1: true }, Decode: [1, 0] }, ''],
  ['one row less', { Height: 63 }, ''],
  ['one row less, on a page that becomes an image', { Height: 63 }, 'q BT /F 12 Tf 7 Tr 62 62 Td (x) Tj ET Q '],
])('a second object that reads the same scan differently (%s) does not keep the original in the file', async (_, change, more) => {
  const doc = await PDFDocument.load(await file('CCITTFaxDecode', fax(), { DecodeParms: { K: -1, Columns: WIDTH, Rows: HEIGHT } }, 2)), [first, second] = doc.getPages(), objects = second.node.normalizedEntries().XObject
  const scan = objects.lookup(n('Scan')) as PDFRawStream, dict = scan.dict.clone()
  for (const [name, value] of Object.entries(change)) dict.set(n(name), doc.context.obj(value as never))
  objects.set(n('Scan'), doc.context.register(PDFRawStream.of(dict, scan.contents)))
  second.node.set(n('Contents'), doc.context.register(doc.context.stream('q 0 0 50 200 re W n q 128 0 0 128 20 20 cm /Scan Do Q Q')))
  first.node.set(n('Contents'), doc.context.register(doc.context.stream(`q 128 0 0 128 20 20 cm /Scan Do Q ${more}`)))
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), pages = await inspectPages(bytes, 'original')
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, x: 60, y: 60, width: 30, height: 30, fill }] } as never, nodeEnv())
  expect(result.plans.map(plan => plan.kind)).toEqual(['raster', 'raster'])
  const images = (await PDFDocument.load(new Uint8Array(result.source.bytes))).context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(n('Width'))?.toString() === String(WIDTH))
  expect(images).toEqual([])
})
