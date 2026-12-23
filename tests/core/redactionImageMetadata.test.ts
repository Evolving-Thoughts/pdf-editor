// Found with the real Kindergeldantrag: its logo carried an old file name with the redacted word.
import { describe, expect, test } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { cleanImages, withoutJpegMetadata } from '../../src/core/redaction/imageMetadata'
import { finishRedaction, KEPT_ORIGINAL } from '../../src/core/pdf/redactionPipeline'
import { inspectPages } from '../../src/core/pdf/pageOperations'

const ascii = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0))
const segment = (marker: number, body: Uint8Array) => Uint8Array.of(0xff, marker, body.length + 2 >> 8, body.length + 2 & 255, ...body)
const picture = () => {
  const canvas = createCanvas(16, 16), context = canvas.getContext('2d')
  context.fillStyle = '#c03020'; context.fillRect(0, 0, 16, 16); context.fillStyle = '#2040c0'; context.fillRect(4, 4, 6, 6)
  return new Uint8Array(canvas.toBuffer('image/jpeg'))
}
const insert = (jpeg: Uint8Array, ...segments: Uint8Array[]) => Uint8Array.from([...jpeg.subarray(0, 2), ...segments.flatMap(s => [...s]), ...jpeg.subarray(2)])
const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(Buffer.from(text))
const pixels = async (jpeg: Uint8Array) => { const image = await loadImage(Buffer.from(jpeg)), canvas = createCanvas(16, 16), context = canvas.getContext('2d'); context.drawImage(image, 0, 0); return [...context.getImageData(0, 0, 16, 16).data] }
const pdf = async (jpeg: Uint8Array) => { const d = await PDFDocument.create(), page = d.addPage([200, 200]); page.drawImage(await d.embedJpg(jpeg), { x: 100, y: 100, width: 50, height: 50 }); return new Uint8Array(await d.save({ useObjectStreams: false })) }

describe('a JPEG says nothing beside its pixels', () => {
  test('Exif, Photoshop data and comments go; colour data and pixels stay', async () => {
    const jpeg = picture(), full = insert(jpeg, segment(0xe1, ascii('Exif GEHEIM')), segment(0xe2, ascii('ICC_PROFILE\0')), segment(0xed, ascii('8BIM GEHEIM')), segment(0xee, ascii('Adobe\x00d\x00\x00\x00\x00\x01')), segment(0xfe, ascii('GEHEIM')))
    const clean = withoutJpegMetadata(full)!
    expect(has(clean, 'GEHEIM')).toBe(false)
    expect(has(clean, 'ICC_PROFILE') && has(clean, 'Adobe')).toBe(true)
    expect(await pixels(withoutJpegMetadata(insert(jpeg, segment(0xe1, ascii('Exif GEHEIM'))))!)).toEqual(await pixels(jpeg))
  })
  test('previews and notes between the scans and behind the picture go too', async () => {
    const jpeg = picture(), scan = jpeg.findIndex((v, i) => v === 0xff && jpeg[i + 1] === 0xda), jfif = Uint8Array.from([...ascii('JFIF\0\x01\x01\0\0\x01\0\x01\x01\x02'), ...ascii('GEHEIM')])
    const body = jpeg[3] === 0xe0 ? jpeg.subarray(2 + 2 + (jpeg[4] << 8 | jpeg[5])) : jpeg.subarray(2)
    const full = Uint8Array.from([0xff, 0xd8, ...segment(0xe0, jfif), ...segment(0xe0, ascii('JFXX\0GEHEIM')), ...segment(0xe2, ascii('MPF\0GEHEIM')), ...body.subarray(0, -2), ...segment(0xfe, ascii('GEHEIM')), 0xff, 0xd9, ...ascii('GEHEIM')])
    expect(scan).toBeGreaterThan(0)
    const clean = withoutJpegMetadata(full)!
    expect(has(clean, 'GEHEIM')).toBe(false)
    expect(has(clean, 'JFIF')).toBe(true)
    expect(await pixels(clean)).toEqual(await pixels(jpeg))
  })
  test('nothing to drop, or not readable as a JPEG: left as it is', () => {
    expect(withoutJpegMetadata(picture())).toBeUndefined()
    for (const broken of [ascii('nope'), Uint8Array.of(0xff, 0xd8), Uint8Array.of(0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1), Uint8Array.of(0xff, 0xd8, 0xff, 0xe1, 0, 0)]) expect(withoutJpegMetadata(broken)).toBeUndefined()
  })
  test('the redacted word in the logo of another place leaves the finished file', async () => {
    const bytes = await pdf(insert(picture(), segment(0xed, ascii('8BIM GEHEIM'))))
    expect(has(bytes, 'GEHEIM')).toBe(true)
    const done = await finishRedaction({ removed: bytes, pages: await inspectPages(bytes, 'x'), rasters: [], areas: [{ pageIndex: 0, x: 10, y: 10, width: 20, height: 20, fill: 'black' }] as never, canaries: ['GEHEIM'], vanish: [] })
    if (done.kind !== 'done') throw new Error(done.kind)
    expect(has(done.bytes, 'GEHEIM')).toBe(false)
    expect(done.findings.filter(finding => finding.kind === 'canary')).toEqual([])
  })
  test('an original that must vanish is still recognised, although cleaning would change its bytes', async () => {
    const jpeg = insert(picture(), segment(0xfe, ascii('x'))), bytes = await pdf(jpeg)
    const stored = (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().map(([, o]) => o).find((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.has(PDFName.of('Width')))!
    await expect(finishRedaction({ removed: bytes, pages: await inspectPages(bytes, 'x'), rasters: [], areas: [], canaries: [], vanish: [stored.contents] })).rejects.toMatchObject({ msg: KEPT_ORIGINAL })
  })
  test('a file without such data comes back unchanged', async () => { const bytes = await pdf(picture()); expect(await cleanImages(bytes)).toBe(bytes) })
})
