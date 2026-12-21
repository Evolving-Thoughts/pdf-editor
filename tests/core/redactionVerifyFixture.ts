// Helpers for the T26.1 verifier tests: today's raster output in Node and an "unprotected" cover-only version.
import { crc32, deflateSync } from 'node:zlib'
import { PDFDocument, PDFName, PDFDict, StandardFonts } from 'pdf-lib'
import { composePages, inspectPages } from '../../src/core/pdf/pageOperations'
import { writeRasterSource } from '../../src/core/pdf/rasterSource'
import { maskPixels } from '../../src/core/pdf/rasterMask'
import { pageSize } from '../../src/core/pages'
import type { VerifyArea } from '../../src/core/redaction/verify'
import { redactionFixtures } from '../../scripts/fixtures/redaction-fixtures.mjs'

export interface Fixture { id: string; title: string; bytes: Uint8Array; areas: VerifyArea[]; canaries: { texts: string[]; codes: Uint8Array[] }; unprotected: string[]; fallback?: string; cleaned?: string[] }
let cache: Promise<Fixture[]> | undefined
export const fixtures = () => (cache ??= redactionFixtures() as Promise<Fixture[]>)
export async function fixture(id: string) { const found = (await fixtures()).find(f => f.id === id); if (!found) throw new Error(id); return found }

function chunk(type: string, data: Uint8Array) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}
/** An RGB PNG: `pixel` gives [r, g, b] per pixel (row 0 at the top). */
export function png(width: number, height: number, pixel: (i: number, j: number) => [number, number, number]) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) { const o = j * (width * 3 + 1) + 1 + i * 3; [raw[o], raw[o + 1], raw[o + 2]] = pixel(i, j) }
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))]))
}
const DPI = 100
/**
 * The page image rasterizePage would produce: arbitrary page pixels, the area masks
 * from the same `maskPixels` it uses. `leak` leaves one pixel of a mask unpainted.
 */
export function rasterPng(view: { width: number; height: number }, areas: VerifyArea[], leak = false) {
  const width = Math.ceil(view.width * DPI / 72), height = Math.ceil(view.height * DPI / 72)
  const masks = areas.map(area => ({ area, px: maskPixels(area, view, { width, height }) }))
  const target = masks[0].px, leakAt = [target.left + Math.floor(target.width / 2), target.top + Math.floor(target.height / 2)]
  return png(width, height, (i, j) => {
    if (leak && i === leakAt[0] && j === leakAt[1]) return [10, 200, 30]
    for (const { area, px } of masks) if (i >= px.left && i < px.left + px.width && j >= px.top && j < px.top + px.height) return area.fill === 'white' ? [255, 255, 255] : [0, 0, 0]
    const v = 40 + ((i * 7 + j * 13) % 180); return [v, v, 255 - v]
  })
}
/** Today's raster path (prepareRedaction minus the pdf.js rendering): raster source + secure composition.
 *  Without a leak it is built once per file and input; every caller gets its own copy. */
export async function rasterOutput(bytes: Uint8Array, areas: VerifyArea[], { leak = false } = {}) {
  if (leak) return freshRasterOutput(bytes, areas, true)
  const byAreas = rasterOutputs.get(bytes) ?? new WeakMap<VerifyArea[], Promise<Uint8Array>>()
  rasterOutputs.set(bytes, byAreas)
  let run = byAreas.get(areas)
  if (!run) byAreas.set(areas, run = freshRasterOutput(bytes, areas, false))
  return (await run).slice()
}
const rasterOutputs = new WeakMap<Uint8Array, WeakMap<VerifyArea[], Promise<Uint8Array>>>()
async function freshRasterOutput(bytes: Uint8Array, areas: VerifyArea[], leak: boolean) {
  const pages = await inspectPages(bytes, 'fixture'), rows = []
  for (const [index, page] of pages.entries()) {
    const marks = areas.filter(area => area.pageIndex === index)
    if (marks.length) rows.push({ page, png: rasterPng(pageSize(page), marks, leak && !rows.length) })
  }
  const result = await writeRasterSource(rows), replaced = new Map(result.replacements.map(page => [page.id, page]))
  return new Uint8Array(await composePages(bytes, [result.source], pages.map(page => replaced.get(page.id) ?? page), { secure: true }))
}
/** "Abdecken": the original with an opaque bar painted over each area (in the page's display coordinates). */
export async function coverOnly(bytes: Uint8Array, areas: VerifyArea[]) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  for (const area of areas) {
    const page = doc.getPage(area.pageIndex), box = page.getCropBox(), rotation = page.getRotation().angle % 360
    // Undo the display rotation (inverse of the verifier's mapping), then paint in user space.
    const corners = [[area.x, area.y], [area.x + area.width, area.y + area.height]].map(([dx, dy]) => rotation === 90 ? [box.x + box.width - dy, box.y + dx] : rotation === 180 ? [box.x + box.width - dx, box.y + box.height - dy] : rotation === 270 ? [box.x + dy, box.y + box.height - dx] : [box.x + dx, box.y + dy])
    const x = Math.min(corners[0][0], corners[1][0]), y = Math.min(corners[0][1], corners[1][1])
    const content = `q ${area.fill === 'white' ? '1 g' : '0 g'} ${x} ${y} ${Math.abs(corners[1][0] - corners[0][0])} ${Math.abs(corners[1][1] - corners[0][1])} re f Q`
    page.node.addContentStream(doc.context.register(doc.context.flateStream(content)))
  }
  return new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
}
/** Appends raw content (and optional resources) to one page of a finished file. */
export async function withContent(bytes: Uint8Array, pageIndex: number, content: string | Uint8Array, edit?: (doc: PDFDocument, resources: PDFDict) => void | Promise<void>) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), page = doc.getPage(pageIndex)
  let resources = page.node.Resources()
  if (!resources) { resources = doc.context.obj({}); page.node.set(PDFName.of('Resources'), resources) }
  await edit?.(doc, resources)
  page.node.addContentStream(doc.context.register(doc.context.flateStream(content)))
  return new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
}
export async function edited(bytes: Uint8Array, edit: (doc: PDFDocument) => void | Promise<void>) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }); await edit(doc)
  return new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
}
/** The page's XObject dictionary (created if missing), so a test adds to it instead of replacing the page image. */
export function xobjects(doc: PDFDocument, resources: PDFDict) {
  let dict = resources.lookup(PDFName.of('XObject'))
  if (!(dict instanceof PDFDict)) { dict = doc.context.obj({}); resources.set(PDFName.of('XObject'), dict) }
  return dict as PDFDict
}
export async function addHelvetica(doc: PDFDocument, resources: PDFDict, key = 'Hv') {
  const font = await doc.embedFont(StandardFonts.Helvetica)
  let fonts = resources.lookup(PDFName.of('Font'))
  if (!(fonts instanceof PDFDict)) { fonts = doc.context.obj({}); resources.set(PDFName.of('Font'), fonts) }
  ;(fonts as PDFDict).set(PDFName.of(key), font.ref)
}
