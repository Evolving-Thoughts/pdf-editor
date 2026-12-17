// T39.4 hit rate on real forms: their own fields are the answer key. The fields are taken out (a rigid form), the suggestions
// are compared with where the fields were. Runs where the real fixtures are on disk (tests/fixtures, not in git).
import { describe, expect, test } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFCheckBox, PDFTextField } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { searchFragments } from '../../src/core/pdf/pageText'
import { pageText } from '../../src/core/textCache'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { preparePdf } from '../../src/core/pdf/unlockPdf'
import { createCanvas } from '@napi-rs/canvas'
import { grayOf } from '../../src/core/scan/raster'
import { suggestForDigitalPage, suggestForPicture, textPointOf } from '../../src/core/formFields/pageInput'
import type { Rect } from '../../src/core/formFields/detect'

/** What each form must reach at least, as measured on 2026-12-17 (kg1 75 %/93 %, character sheet 50 %/40 %, W-9 52 %/75 %;
 *  kg1 as a 150-dpi picture with noise 73 %/80 %). The character sheet's fields are mostly large free areas. */
const FLOOR: Record<string, { recall: number; precision: number }> = {
  'kg1.pdf': { recall: 0.7, precision: 0.85 }, 'dod_character.pdf': { recall: 0.4, precision: 0.3 }, 'fw9.pdf': { recall: 0.45, precision: 0.7 },
}
const FORMS = Object.keys(FLOOR).map(name => new URL(`../fixtures/${name}`, import.meta.url))

const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
const size = (r: Rect) => (r.right - r.left) * (r.bottom - r.top)
/** A suggestion hits a field when they share most of the smaller one. */
const hits = (a: Rect, b: Rect) => overlap(a, b) > 0.4 * Math.min(size(a), size(b))

async function rigid(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes)
  const pages = await inspectPages(bytes, 'original')
  const answers: Rect[][] = pages.map(() => [])
  for (const field of doc.getForm().getFields()) {
    if (!(field instanceof PDFTextField || field instanceof PDFCheckBox)) continue
    for (const widget of field.acroField.getWidgets()) {
      const pageIndex = doc.getPages().findIndex(page => page.node.Annots()?.asArray().some(ref => doc.context.lookup(ref) === widget.dict))
      if (pageIndex < 0 || widget.getFlags() & 2) continue
      const r = widget.getRectangle(), a = textPointOf(pages[pageIndex], r.x, r.y), b = textPointOf(pages[pageIndex], r.x + r.width, r.y + r.height)
      answers[pageIndex].push({ left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) })
    }
  }
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (annots) page.node.set(PDFName.of('Annots'), doc.context.obj(annots.asArray().filter(ref => (doc.context.lookup(ref) as PDFDict).get(PDFName.of('Subtype'))?.toString() !== '/Widget')))
  }
  doc.catalog.delete(PDFName.of('AcroForm'))
  return { bytes: await doc.save(), answers }
}

describe.skipIf(!FORMS.every(existsSync))('T39.4: hit rate on real forms with their fields taken out', () => {
  test('most fields are found again, and most suggestions are fields', async () => {
    const rows: string[] = []
    for (const file of FORMS) {
      const { bytes, answers } = await rigid(await preparePdf(new Uint8Array(readFileSync(file))))
      const pages = await inspectPages(bytes, 'original'), source = await PDFDocument.load(bytes)
      const task = getDocument({ data: bytes.slice() }), pdf = await task.promise
      let fields = 0, found = 0, suggested = 0, right = 0
      for (const [index, page] of pages.entries()) {
        const view = await pdf.getPage(index + 1), viewport = view.getViewport({ scale: 1 })
        const text = pageText(index, searchFragments(await view.getTextContent(), viewport), { width: viewport.width, height: viewport.height })
        const suggestions = await suggestForDigitalPage(page, source, text, [])
        fields += answers[index].length; suggested += suggestions.length
        found += answers[index].filter(answer => suggestions.some(s => hits(s.rect, answer))).length
        right += suggestions.filter(s => answers[index].some(answer => hits(s.rect, answer))).length
      }
      await task.destroy()
      const recall = found / fields, precision = right / Math.max(1, suggested)
      const name = file.pathname.split('/').at(-1)!
      expect(recall, name).toBeGreaterThanOrEqual(FLOOR[name].recall)
      expect(precision, name).toBeGreaterThanOrEqual(FLOOR[name].precision)
      rows.push(`${file.pathname.split('/').at(-1)}: ${found}/${fields} Felder gefunden (${Math.round(recall * 100)} %), ${right}/${suggested} Vorschläge richtig (${Math.round(precision * 100)} %)`)
      expect(fields).toBeGreaterThan(0)
    }
    console.log(rows.join('\n'))
  }, 60_000)

  test('as a scan: kg1 drawn as a 150-dpi picture with noise, the page text standing in for recognized words', async () => {
    const { bytes, answers } = await rigid(await preparePdf(new Uint8Array(readFileSync(FORMS[0]))))
    const pages = await inspectPages(bytes, 'original')
    const task = getDocument({ data: bytes.slice() }), pdf = await task.promise
    let fields = 0, found = 0, suggested = 0, right = 0, seed = 11
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (const [index, page] of pages.entries()) {
      const view = await pdf.getPage(index + 1), viewport = view.getViewport({ scale: 1 }), drawn = view.getViewport({ scale: 150 / 72 })
      const canvas = createCanvas(Math.ceil(drawn.width), Math.ceil(drawn.height)), context = canvas.getContext('2d')
      context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height)
      await view.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: context as unknown as CanvasRenderingContext2D, viewport: drawn }).promise
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const gray = grayOf({ width: image.width, height: image.height, data: image.data as unknown as Uint8ClampedArray })
      for (let i = 0; i < gray.data.length; i++) gray.data[i] = Math.max(0, Math.min(255, gray.data[i] - 20 + Math.floor(random() * 30)))
      const text = pageText(index, searchFragments(await view.getTextContent(), viewport), { width: viewport.width, height: viewport.height })
      const suggestions = suggestForPicture(page, gray, text, [])
      fields += answers[index].length; suggested += suggestions.length
      found += answers[index].filter(answer => suggestions.some(s => hits(s.rect, answer))).length
      right += suggestions.filter(s => answers[index].some(answer => hits(s.rect, answer))).length
    }
    await task.destroy()
    console.log(`kg1.pdf als Bild: ${found}/${fields} Felder gefunden (${Math.round(found / fields * 100)} %), ${right}/${suggested} Vorschläge richtig (${Math.round(right / Math.max(1, suggested) * 100)} %)`)
    expect(found / fields).toBeGreaterThanOrEqual(0.65)
    expect(right / suggested).toBeGreaterThanOrEqual(0.7)
  }, 60_000)
})
