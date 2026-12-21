// Setzen per Enter auf gezeichnete Linien (offene-punkte.md): welche waagerechten Linien einer Seite als Formularlinie gelten.
import { describe, expect, test } from 'vitest'
import { PDFDocument, PDFOperator, PDFOperatorNames as Ops, PDFNumber, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { searchFragments } from '../../src/core/pdf/pageText'
import { pageText, type PageText } from '../../src/core/textCache'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { drawnFillLines } from '../../src/core/formFields/pageInput'
import { textSpot } from '../../src/core/keyboardPlacement'
import type { GlyphBox } from '../../src/core/textCover'

const H = 842
const up = (y: number) => H - y

async function readText(bytes: Uint8Array): Promise<PageText> {
  const task = getDocument({ data: bytes.slice() }), pdf = await task.promise
  const page = await pdf.getPage(1), viewport = page.getViewport({ scale: 1 })
  const fragments = searchFragments(await page.getTextContent(), viewport)
  await task.destroy()
  return pageText(0, fragments, { width: viewport.width, height: viewport.height })
}

async function linesOf(draw: (page: PDFPage, font: PDFFont) => void) {
  const doc = await PDFDocument.create(), page = doc.addPage([595, H]), font = await doc.embedFont(StandardFonts.Helvetica)
  draw(page, font)
  const bytes = await doc.save()
  const [shown] = await inspectPages(bytes, 'original')
  const text = await readText(bytes)
  return { lines: await drawnFillLines(shown, await PDFDocument.load(bytes), text), text }
}

const write = (page: PDFPage, font: PDFFont, text: string, x: number, top: number, size = 11) => page.drawText(text, { x, y: up(top) - size * 0.8, size, font })
const ops = (page: PDFPage, ...list: [string, ...number[]][]) =>
  page.pushOperators(...list.map(([name, ...args]) => PDFOperator.of(name as Ops, args.map(n => PDFNumber.of(n)))))
/** A stroked path `m l S` across the page at `top` (text points). */
const strokedLine = (page: PDFPage, x0: number, x1: number, top: number) => ops(page, ['q'], ['w', 0.7], ['m', x0, up(top)], ['l', x1, up(top)], ['S'], ['Q'])
/** A thin filled `re` bar, as many form programs draw their lines. */
const filledBar = (page: PDFPage, x: number, width: number, top: number) => ops(page, ['q'], ['re', x, up(top) - 0.5, width, 0.5], ['f'], ['Q'])

const near = (line: GlyphBox, left: number, right: number, top: number) => Math.abs(line.left - left) < 3 && Math.abs(line.right - right) < 3 && Math.abs((line.bottom) - top) < 3

describe('drawn fill lines for Enter (Setzen per Tastatur)', () => {
  test('a stroked line after a caption is a fill line, starting after the caption', async () => {
    const { lines } = await linesOf((page, font) => { write(page, font, 'Name:', 60, 100); strokedLine(page, 60, 300, 112) })
    expect(lines).toHaveLength(1)
    expect(lines[0].left).toBeGreaterThan(85)
    expect(near(lines[0], lines[0].left, 300, 112)).toBe(true)
    expect(lines[0].baseline).toBeLessThan(112)
    expect(lines[0].baseline).toBeGreaterThan(108)
  })

  test('a thin filled rectangle (re f) is a fill line too', async () => {
    const { lines } = await linesOf((page, font) => { write(page, font, 'Ort', 60, 200); filledBar(page, 90, 200, 212) })
    expect(lines).toHaveLength(1)
    expect(near(lines[0], 90, 290, 212)).toBe(true)
  })

  test('the edges of a box or a frame are no fill lines', async () => {
    const { lines } = await linesOf(page => page.drawRectangle({ x: 60, y: up(300), width: 300, height: 60, borderWidth: 0.8, borderColor: rgb(0, 0, 0) }))
    expect(lines).toEqual([])
  })

  test('the rules of a table are no fill lines', async () => {
    const { lines } = await linesOf((page, font) => {
      for (const top of [400, 420, 440, 460]) strokedLine(page, 60, 460, top)
      for (const x of [60, 260, 460]) ops(page, ['q'], ['w', 0.7], ['m', x, up(400)], ['l', x, up(460)], ['S'], ['Q'])
      write(page, font, 'Artikel', 64, 404); write(page, font, 'Preis', 264, 404)
    })
    expect(lines).toEqual([])
  })

  test('an underline under text and a rule across the page are no fill lines', async () => {
    const { lines } = await linesOf((page, font) => {
      write(page, font, 'Wichtiger Hinweis zur Abgabe', 60, 500); strokedLine(page, 60, 210, 512)
      strokedLine(page, 10, 585, 600)
    })
    expect(lines).toEqual([])
  })

  test('Enter sets the textbox at the start of the drawn line, standing on it', async () => {
    const { lines } = await linesOf((page, font) => { write(page, font, 'Name:', 60, 100); strokedLine(page, 60, 300, 112) })
    const spot = textSpot({ middle: { x: 300, y: up(130) }, pageSize: { width: 595, height: H }, view: { left: 0, top: 0, right: 595, bottom: 400 }, glyphs: [], lines, selection: null })
    expect(spot.at).toBe('line')
    expect(spot.point.x).toBeCloseTo(lines[0].left + 1)
    expect(up(spot.point.y)).toBeCloseTo(lines[0].baseline!)
  })
})
