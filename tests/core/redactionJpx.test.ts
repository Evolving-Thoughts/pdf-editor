// JPEG 2000 images: an area whitens or blackens their pixels, the rest of the page stays as it is. What programs could show
// in different ways makes the page an image instead.
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import * as fc from 'fast-check'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { jpxInfo } from '../../src/core/redaction/jpxInfo'
import { colourJpx, greyJpx, jp2 } from './jpxSamples'
import { nodeEnv, openView } from './redactionEnv'

const n = PDFName.of
type Entries = Record<string, unknown>
const GREY = { Width: 128, Height: 64, BitsPerComponent: 8, ColorSpace: 'DeviceGray' }, COLOUR = { Width: 32, Height: 32, BitsPerComponent: 8, ColorSpace: 'DeviceRGB' }
const plain = ({ ColorSpace: _, ...rest }: Entries): Entries => { void _; return rest }
/** Pages with some text and the image from 20 to 148 both ways, a file pixel per point or more. */
async function file(data: Uint8Array, entries: Entries, pages = 1) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const scan = doc.context.register(PDFRawStream.of(doc.context.obj({ Type: 'XObject', Subtype: 'Image', Filter: 'JPXDecode', ...entries } as never) as never, data))
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([200, 200])
    page.node.setXObject(n('Scan'), scan); page.node.setFontDictionary(n('F'), font.ref)
    page.node.set(n('Contents'), doc.context.register(doc.context.stream('q 128 0 0 128 20 20 cm /Scan Do Q BT /F 12 Tf 20 170 Td (Bleibt Text) Tj ET')))
  }
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
async function picture(bytes: Uint8Array, index = 0) {
  const view = await openView(bytes, 72), image = await loadImage(Buffer.from((await view.rasterize(index, [])).png)), canvas = createCanvas(200, 200), context = canvas.getContext('2d')
  await view.destroy(); context.drawImage(image, 0, 0)
  return (x: number, y: number) => [...context.getImageData(x, 199 - y, 1, 1).data.subarray(0, 3)]
}
const AREA = { x: 60, y: 60, width: 32, height: 32 }
async function redact(bytes: Uint8Array, fill: 'black' | 'white' = 'white') {
  const pages = await inspectPages(bytes, 'original')
  return prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, ...AREA, fill }] } as never, nodeEnv())
}
const holds = async (bytes: Uint8Array, data: Uint8Array) => (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().some(([, o]) => o instanceof PDFRawStream && Buffer.from(o.contents).includes(Buffer.from(data.subarray(-60))))
/** A profile of the shape a reader checks: its length and the colour model. */
const profile = (model: string, length = 132) => { const data = new Array<number>(length).fill(0); data[2] = length >> 8; data[3] = length & 255; [...model].forEach((c, i) => { data[16 + i] = c.charCodeAt(0) }); return data }

describe.each([
  ['grey', greyJpx, GREY],
  ['colour', colourJpx, COLOUR],
  ['colour, named by the image alone', jp2(colourJpx, [['colr', [1, 0, 0, 0, 0, 0, 16]]]), plain(COLOUR)],
  ['grey, named by the image alone', jp2(greyJpx, [['colr', [1, 0, 0, 0, 0, 0, 17]]]), plain(GREY)],
])('an image in JPEG 2000 (%s)', (_, data, entries) => {
  it.each(['black', 'white'] as const)('loses what lies under the area (%s), and nothing else, on every page that shows it', async fill => {
    const bytes = await file(data, entries, 2), before = await picture(bytes), result = await redact(bytes, fill)
    expect(result.plans[0].kind).toBe('precise')
    const out = new Uint8Array(result.source.bytes), colour = fill === 'black' ? 0 : 255
    expect(await holds(bytes, data)).toBe(true)
    expect(await holds(out, data)).toBe(false)
    for (const index of [0, 1]) {
      const after = await picture(out, index)
      for (let x = 22; x < 146; x += 3) for (let y = 22; y < 146; y += 3) {
        const beside = x < AREA.x - 5 || x > AREA.x + AREA.width + 5 || y < AREA.y - 5 || y > AREA.y + AREA.height + 5
        if (beside) expect(after(x, y), `${x} ${y}`).toEqual(before(x, y))
        else if (x > AREA.x && x < AREA.x + AREA.width - 1 && y > AREA.y && y < AREA.y + AREA.height - 1) expect(after(x, y), `${x} ${y}`).toEqual([colour, colour, colour])
      }
    }
    const view = await openView(out)
    expect((await view.text(0)).map(f => f.text).join('')).toContain('Bleibt Text')
    await view.destroy()
  })
})

it.each([['grey', greyJpx, GREY], ['colour', colourJpx, COLOUR]] as const)('a copy of the same image (%s) as an object of its own loses it too: no original stays', async (_, data, entries) => {
  const doc = await PDFDocument.load(await file(data, entries, 3))
  for (const page of doc.getPages().slice(1)) {
    const objects = page.node.normalizedEntries().XObject, scan = objects.lookup(n('Scan')) as PDFRawStream
    objects.set(n('Scan'), doc.context.register(PDFRawStream.of(scan.dict.clone(), scan.contents.slice())))
  }
  const result = await redact(new Uint8Array(await doc.save({ useObjectStreams: false }))), out = new Uint8Array(result.source.bytes)
  expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
  expect(await holds(out, data)).toBe(false)
  for (const index of [0, 1, 2]) expect((await picture(out, index))(75, 75)).toEqual([255, 255, 255])
})

const with16Bit = Uint8Array.from(greyJpx, (byte, i) => i === 42 ? 15 : byte), halved = Uint8Array.from(colourJpx, (byte, i) => i === 46 || i === 47 ? 2 : byte)
it.each<[string, Uint8Array, Entries]>([
  ['transparency inside the data', colourJpx, { ...COLOUR, SMaskInData: 1 }],
  ['no word about its colours', colourJpx, plain(COLOUR)],
  ['colours that do not fit the data', colourJpx, { ...COLOUR, ColorSpace: 'DeviceGray' }],
  ['another size than stated', greyJpx, { ...GREY, Width: 64 }],
  ['a Decode array', greyJpx, { ...GREY, Decode: [1, 0] }],
  ['a mask made of colour values', greyJpx, { ...GREY, Mask: [0, 10] }],
  ['sixteen bits', with16Bit, GREY],
  ['colours in half the size', halved, COLOUR],
  ['a colour table', jp2(greyJpx, [['colr', [1, 0, 0, 0, 0, 0, 17]], ['pclr', [0, 1, 1, 7, 0]]]), GREY],
  ['an opacity channel', jp2(colourJpx, [['colr', [1, 0, 0, 0, 0, 0, 16]], ['cdef', [0, 1, 0, 0, 0, 1, 0, 0]]]), COLOUR],
  ['YCC colours', jp2(colourJpx, [['colr', [1, 0, 0, 0, 0, 0, 18]]]), COLOUR],
  ['damaged data', greyJpx.slice(0, 60), GREY],
])('an image with %s makes the page an image, as before; its data does not stay', async (_, data, entries) => {
  const result = await redact(await file(data, entries))
  expect(result.plans[0]).toMatchObject({ kind: 'raster', reason: 'image-filter' })
  expect(await holds(new Uint8Array(result.source.bytes), data)).toBe(false)
})

describe('what the headers say', () => {
  it('size and colours', () => {
    expect(jpxInfo(greyJpx)).toEqual({ width: 128, height: 64, colours: 1 })
    expect(jpxInfo(jp2(colourJpx, [['colr', [1, 0, 0, 0, 0, 0, 16]]]))).toEqual({ width: 32, height: 32, colours: 3, space: 'DeviceRGB' })
    expect(jpxInfo(jp2(colourJpx, [['colr', [2, 0, 0, ...profile('RGB ')]]]))?.space).toHaveLength(132)
    expect(jpxInfo(jp2(colourJpx, [['colr', [2, 0, 0, ...profile('CMYK')]]]))).toBeUndefined()
  })
  it('damaged headers never throw', () => {
    const whole = jp2(colourJpx, [['colr', [2, 0, 0, ...profile('RGB ')]]])
    fc.assert(fc.property(fc.nat(whole.length), fc.array(fc.tuple(fc.nat(260), fc.nat(255)), { maxLength: 6 }), (length, changes) => {
      const data = whole.slice(0, length)
      for (const [at, value] of changes) if (at < data.length) data[at] = value
      expect(() => jpxInfo(data)).not.toThrow()
    }), { numRuns: 2000 })
  })
})
