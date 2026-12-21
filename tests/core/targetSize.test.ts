import { describe, expect, test } from 'vitest'
import { concatTransformationMatrix, drawObject, PDFDocument, PDFName, popGraphicsState, pushGraphicsState } from 'pdf-lib'
import type { CompressionLevel, ImageEncoder } from '../../src/core/pdf/compressPdf'
import { compressToTarget, MB, parseTargetMb, READABLE_FLOOR, TARGET_LEVELS } from '../../src/core/pdf/targetSize'
import { runExport } from '../../src/core/pdf/exportPipeline'
import { inspectPages } from '../../src/core/pdf/pageOperations'

/** Noise does not deflate: like a real scan, the pixels cost about what they weigh. */
function noise(length: number, seed = 1) {
  const bytes = new Uint8Array(length)
  let x = seed
  for (let i = 0; i < length; i++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5
    bytes[i] = x & 255
  }
  return bytes
}

/** A JPEG whose size follows pixels × quality, as real encoders roughly do; only its header is read. */
function fakeJpeg(width: number, height: number, quality: number) {
  const header = [0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]
  const bytes = new Uint8Array(header.length + Math.round(width * height * quality * 0.25) + 2)
  bytes.set(header)
  bytes[bytes.length - 2] = 0xff
  bytes[bytes.length - 1] = 0xd9
  return bytes
}

const PIXELS = noise(2480 * 3508 * 3, 7)
const levelsSeen: CompressionLevel[] = []
const encode: ImageEncoder = async (image, level) => {
  levelsSeen.push(level)
  const scale = Math.min(1, level.maxEdge / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale)), height = Math.max(1, Math.round(image.height * scale))
  // Lossless pixels must lose against the JPEG, as for a photographed or scanned page.
  return { width, height, rgb: PIXELS.slice(0, width * height * 3), jpeg: fakeJpeg(width, height, level.jpegQuality) }
}

/** One A4 page scanned at 300 dpi in gray: about 8.7 MB. Built once; every test gets its own copy. */
let builtScan: Promise<Uint8Array> | undefined
const scanPdf = async () => (await (builtScan ??= buildScanPdf())).slice()
async function buildScanPdf() {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const width = 2480, height = 3508
  const ref = doc.context.register(doc.context.flateStream(noise(width * height), {
    Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: 'DeviceGray', BitsPerComponent: 8,
  }))
  page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Scan: ref } }))
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(595, 0, 0, 842, 0, 0), drawObject('Scan'), popGraphicsState())
  return doc.save()
}

describe('T39.6: compress to a target size', () => {
  test('a large scan reaches the target with the mildest level that fits, not a stronger one', async () => {
    const scan = await scanPdf()
    expect(scan.length).toBeGreaterThan(8 * MB)
    levelsSeen.length = 0
    const outcome = await compressToTarget(scan, 0.5 * MB, encode)
    expect(outcome.kind).toBe('fits')
    if (outcome.kind !== 'fits') return
    expect(outcome.bytes.length).toBeLessThanOrEqual(0.5 * MB)
    // The next milder level is too big, so the search may not stop earlier.
    expect(outcome.step).toBe(2)
    const milder = await compressToTarget(scan, outcome.bytes.length - 1, encode)
    expect(milder.kind === 'fits' && milder.step).toBe(3)
    // Floor first, then a binary search: never more passes than 1 + log2(levels).
    expect(new Set(levelsSeen.slice(0, 3))).toEqual(new Set([READABLE_FLOOR, TARGET_LEVELS[2], TARGET_LEVELS[1]]))
    const back = await PDFDocument.load(outcome.bytes)
    expect(back.getPageCount()).toBe(1)
  })

  test('an unreachable target says the smallest size reached and why, and never goes below the readability floor', async () => {
    const scan = await scanPdf()
    levelsSeen.length = 0
    const outcome = await compressToTarget(scan, 0.1 * MB, encode)
    expect(outcome).toMatchObject({ kind: 'unreachable', reason: 'images', level: READABLE_FLOOR, target: 0.1 * MB })
    expect(outcome.bytes.length).toBeGreaterThan(0.1 * MB)
    expect(outcome.bytes.length).toBeLessThan(scan.length / 10)
    expect(levelsSeen).toEqual([READABLE_FLOOR])
  })

  test('a file without images it may shrink is unreachable because of its content, and stays as it was', async () => {
    const doc = await PDFDocument.create()
    doc.addPage().drawText('Nur Text '.repeat(200), { size: 8, maxWidth: 500 })
    const bytes = await doc.save()
    const outcome = await compressToTarget(bytes, 100, encode)
    expect(outcome).toMatchObject({ kind: 'unreachable', reason: 'content', optimizedImages: 0 })
    expect(outcome.bytes).toBe(bytes)
  })

  test('a file that already fits is left alone; cancelling stops the search', async () => {
    const scan = await scanPdf()
    const already = await compressToTarget(scan, 20 * MB, encode)
    expect(already.bytes).toBe(scan)
    expect({ ...already, bytes: undefined }).toEqual({ kind: 'already', bytes: undefined, target: 20 * MB })
    const controller = new AbortController()
    const progress: number[] = []
    const run = compressToTarget(scan, 0.5 * MB, async (image, level, signal) => {
      controller.abort()
      return encode(image, level, signal)
    }, { signal: controller.signal, onProgress: ({ attempt }) => progress.push(attempt) })
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('the export pipeline runs the search and keeps the unchanged file beside it', async () => {
    const scan = await scanPdf()
    const stages: string[] = []
    const result = await runExport({ original: scan, state: { pages: await inspectPages(scan, 'original'), overlays: [] }, size: { mode: 'target', bytes: 0.5 * MB } }, encode, { onProgress: progress => stages.push(progress.stage) })
    expect(result.target?.kind).toBe('fits')
    expect(result.original.length).toBeGreaterThan(8 * MB)
    expect(stages).toContain('target')
  })

  test('a typed target in MB: comma or point, within sensible limits', () => {
    expect(parseTargetMb('2,5')).toBe(2_500_000)
    expect(parseTargetMb(' 10 ')).toBe(10 * MB)
    expect(parseTargetMb('.5')).toBe(500_000)
    for (const bad of ['', 'abc', '0', '0.01', '-1', '1e3', '5000', '1,2,3']) expect(parseTargetMb(bad)).toBeNull()
  })
})
