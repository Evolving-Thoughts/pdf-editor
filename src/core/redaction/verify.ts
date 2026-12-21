/**
 * Independent verification of a redacted output file (T26.1, Teil A step 6).
 * Works only on the finished bytes and the areas; it shares no logic with the
 * remover (only the content lexer). Fails closed: anything it cannot read is a
 * finding. Framework- and DOM-free so it runs in the export worker.
 */
import { PDFDocument, PDFName, PDFNumber } from 'pdf-lib'
import { checkCanaries } from './canary'
import { locateResidues } from './residues'
import { checkFonts } from './fontCheck'
import { FontRegistry } from './fonts'
import { areaInUserSpace, type PageFrame } from './geometry'
import { paintPage, type PaintContext } from './paint'
import type { VerifyArea, VerifyCanaries, VerifyFinding, VerifyReport } from './types'

export { deriveCanaries } from './canary'
export type { Residue, ResiduePlace, VerifyArea, VerifyCanaries, VerifyFinding, VerifyReport } from './types'

function frameOf(page: ReturnType<PDFDocument['getPage']>): PageFrame {
  const media = page.getMediaBox(), crop = page.getCropBox()
  const x0 = Math.max(media.x, crop.x), y0 = Math.max(media.y, crop.y), x1 = Math.min(media.x + media.width, crop.x + crop.width), y1 = Math.min(media.y + media.height, crop.y + crop.height)
  const box = x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : { x0: media.x, y0: media.y, x1: media.x + media.width, y1: media.y + media.height }
  const unit = page.node.get(PDFName.of('UserUnit')), rotation = ((page.getRotation().angle % 360) + 360) % 360
  return { box, rotation, unit: unit instanceof PDFNumber && unit.asNumber() > 0 ? unit.asNumber() : 1 }
}

export async function verifyRedaction(bytes: Uint8Array, areas: readonly VerifyArea[], canaries: VerifyCanaries): Promise<VerifyReport> {
  const findings: VerifyFinding[] = [], inspected = { glyphs: 0, images: 0, paths: 0 }
  const done = () => ({ ok: findings.length === 0, findings, inspected })
  let doc: PDFDocument
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true }) } catch (error) {
    findings.push({ kind: 'unreadable', where: 'Datei', message: error instanceof Error ? error.message : String(error) })
    return done()
  }
  if (doc.isEncrypted) { findings.push({ kind: 'unreadable', where: 'Datei', message: 'Die Datei ist verschlüsselt.' }); return done() }
  const pages = doc.getPages()
  for (const area of areas) {
    if (!Number.isInteger(area.pageIndex) || area.pageIndex < 0 || area.pageIndex >= pages.length || ![area.x, area.y, area.width, area.height].every(Number.isFinite) || area.width <= 0 || area.height <= 0)
      findings.push({ kind: 'unreadable', where: `Bereich auf Seite ${area.pageIndex + 1}`, message: 'Der Bereich passt zu keiner Seite der Datei.' })
  }
  const ctx: PaintContext = { fonts: new FontRegistry(), usage: new Map(), procs: new Set(), texts: [], findings, inspected, ops: 0 }
  pages.forEach((page, pageIndex) => {
    const frame = frameOf(page), scoped = areas.filter(a => a.pageIndex === pageIndex).map(a => ({ box: areaInUserSpace(a, frame), fill: a.fill }))
    if (page.node.has(PDFName.of('Thumb'))) findings.push({ kind: 'thumbnail', pageIndex })
    paintPage(ctx, { pageIndex, areas: scoped }, page.node, `Seite ${pageIndex + 1}`)
  })
  findings.push(...checkCanaries(doc, bytes, canaries, ctx.texts))
  findings.push(...checkFonts(doc, ctx.fonts, ctx.usage))
  const residues = locateResidues(doc, findings, ctx.texts, pages.map(frameOf))
  return residues ? { ...done(), residues } : done()
}
