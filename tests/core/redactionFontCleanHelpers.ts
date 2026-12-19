// Test helpers for T26.2b: the whole pipeline in Node (remove → image fallback → clean fonts),
// pdf.js rendering for pixel comparisons, and access to font objects of a finished file.
import { resolve } from 'node:path'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { removeUnderAreas } from '../../src/core/redaction/remove'
import { cleanFonts } from '../../src/core/redaction/fontClean'
import { decodeStream } from '../../src/core/redaction/streams'
import { minimalCff, minimalType1, MINIMAL_GLYPHS } from '../../scripts/fixtures/minimal-fonts.mjs'
import { rasterOutput, type Fixture } from './redactionVerifyFixture'

/** T26.4's order in Node: precise pages from the remover, fallback pages as images, then fonts are cleaned.
 *  It is deterministic, so each fixture runs it once per file; every caller gets its own copies of the bytes. */
export async function pipeline(f: Pick<Fixture, 'bytes' | 'areas'>) {
  let run = pipelines.get(f)
  if (!run) pipelines.set(f, run = freshPipeline(f))
  const { plans, composed, cleaned } = await run
  return { plans: structuredClone(plans), composed: composed.slice(), cleaned: { bytes: cleaned.bytes.slice(), fonts: structuredClone(cleaned.fonts) } }
}
const pipelines = new WeakMap<object, ReturnType<typeof freshPipeline>>()
async function freshPipeline(f: Pick<Fixture, 'bytes' | 'areas'>) {
  const removed = await removeUnderAreas(f.bytes, f.areas)
  const raster = new Set(removed.plans.filter(p => p.kind === 'raster').map(p => Number(p.pageId)))
  const rasterAreas = f.areas.filter(a => raster.has(a.pageIndex))
  const composed = rasterAreas.length ? await rasterOutput(removed.bytes, rasterAreas) : removed.bytes
  const cleaned = await cleanFonts(composed)
  return { plans: removed.plans, composed, cleaned }
}

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })
const save = async (doc: PDFDocument) => new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))

/** RGBA pixels of every page, rendered by pdf.js. */
export async function renderPages(bytes: Uint8Array, scale = 1.5): Promise<Uint8ClampedArray[]> {
  const task = getDocument({ data: bytes.slice(), standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/', verbosity: 0 })
  try {
    const doc = await task.promise, out: Uint8ClampedArray[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i), viewport = page.getViewport({ scale })
      const target = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height)) as { canvas: never; context: CanvasRenderingContext2D }
      await page.render({ canvas: target.canvas, canvasContext: target.context, viewport }).promise
      out.push(target.context.getImageData(0, 0, Math.ceil(viewport.width), Math.ceil(viewport.height)).data)
    }
    return out
  } finally { await task.destroy() }
}
export const differentPixels = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { if (a.length !== b.length) return Infinity; let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) n++; return n }
export const inkPixels = (a: Uint8ClampedArray) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] < 128 && a[i + 3] > 0) n++; return n }

/** The font dictionaries of a file by BaseFont (or Name for Type3 fonts, else the object number). */
export function fontsByName(doc: PDFDocument) {
  const out = new Map<string, PDFDict>()
  for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict) || o.get(PDFName.of('Type'))?.toString() !== '/Font' || o.get(PDFName.of('Subtype'))?.toString() === '/CIDFontType2' || o.get(PDFName.of('Subtype'))?.toString() === '/CIDFontType0') continue
    out.set(o.get(PDFName.of('BaseFont'))?.toString().slice(1).replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '') ?? `obj${ref.objectNumber}`, o)
  }
  return out
}
export function descriptorOf(font: PDFDict): PDFDict {
  const kids = font.lookup(PDFName.of('DescendantFonts'))
  const holder = kids ? (font.context.lookup((kids as unknown as { get(i: number): never }).get(0)) as PDFDict) : font
  return holder.lookup(PDFName.of('FontDescriptor'), PDFDict)
}
/** Font program bytes (decoded) of a font, and the key it sits under. */
export function programOf(font: PDFDict) {
  const descriptor = descriptorOf(font)
  for (const key of ['FontFile', 'FontFile2', 'FontFile3']) {
    const stream = descriptor.lookup(PDFName.of(key))
    if (stream instanceof PDFRawStream) return { key, stream, bytes: decodeStream(stream).bytes }
  }
  throw new Error('Schrift ohne Programm')
}

/** Replaces something of one font in a finished file; `edit` gets the font dicts of the file and of a reference file. */
export async function editFont(bytes: Uint8Array, reference: Uint8Array, fontName: string, edit: (font: PDFDict, original: PDFDict, doc: PDFDocument) => void) {
  const [doc, ref] = await Promise.all([load(bytes), load(reference)])
  const font = fontsByName(doc).get(fontName), original = fontsByName(ref).get(fontName)
  if (!font || !original) throw new Error(`Schrift ${fontName} fehlt`)
  edit(font, original, doc)
  return save(doc)
}
/** Puts new program bytes (and extra stream entries) into a font of a finished file. */
export function setProgram(doc: PDFDocument, font: PDFDict, bytes: Uint8Array, extra: Record<string, number | string> = {}) {
  const { key, stream } = programOf(font)
  const dict: Record<string, unknown> = {}
  for (const [k, v] of stream.dict.entries()) if (!['Length', 'Filter', 'DecodeParms', 'Length1', 'Length2', 'Length3'].includes(k.decodeText())) dict[k.decodeText()] = v
  descriptorOf(font).set(PDFName.of(key), doc.context.register(doc.context.flateStream(bytes, { ...dict, ...extra } as never)))
}

/** A one-page file with a minimal simple font: CFF (optionally with its own encoding or seac) or Type1. */
export async function minimalDoc(kind: 'Type1C' | 'Type1', text: string, { seac = false, encoding = false, pdfEncoding = true, extraPage }: { seac?: boolean; encoding?: boolean; pdfEncoding?: boolean; extraPage?: string } = {}) {
  const doc = await PDFDocument.create()
  const program = kind === 'Type1C' ? { bytes: minimalCff({ seac, encoding }) } : minimalType1({ seac, customEncoding: encoding })
  const file = doc.context.register(doc.context.flateStream(program.bytes, kind === 'Type1C' ? { Subtype: 'Type1C' } : { Length1: (program as { length1: number }).length1, Length2: (program as { length2: number }).length2, Length3: (program as { length3: number }).length3 }))
  const descriptor = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Minimal', Flags: pdfEncoding ? 32 : 4, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80, [kind === 'Type1C' ? 'FontFile3' : 'FontFile']: file }))
  const widths = Array.from({ length: 37 }, (_, i) => ({ 32: 250, 49: 500, 55: 500, 65: 600, 66: 600, 67: 600, 68: 600 })[i + 32] ?? 0)
  const font = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Minimal', FirstChar: 32, LastChar: 68, Widths: widths, ...(pdfEncoding ? { Encoding: 'WinAnsiEncoding' } : {}), FontDescriptor: descriptor }))
  for (const shown of [text, ...(extraPage ? [extraPage] : [])]) {
    const page = doc.addPage([300, 200])
    page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { F: font } }))
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(`BT /F 40 Tf 20 80 Td (${shown}) Tj ET`)))
  }
  return save(doc)
}

/** Adds a page that shows `code` (hex) in the given font, to see whether its glyph still has ink. */
export async function withProbe(bytes: Uint8Array, fontName: string, hex: string) {
  const doc = await load(bytes), font = fontsByName(doc).get(fontName)
  if (!font) throw new Error(`Schrift ${fontName} fehlt`)
  const page = doc.addPage([200, 200])
  page.node.set(PDFName.of('Resources'), doc.context.obj({ Font: { P: doc.context.getObjectRef(font)! } }))
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(`BT /P 120 Tf 20 40 Td <${hex}> Tj ET`)))
  return save(doc)
}
export const charSetOf = (font: PDFDict) => { const v = descriptorOf(font).lookup(PDFName.of('CharSet')); return v instanceof PDFString ? v.decodeText() : undefined }
export { MINIMAL_GLYPHS }
