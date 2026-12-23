import { describe, expect, test } from 'vitest'
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { searchFragments } from '../../src/core/pdf/pageText'
import { pageText, type PageText } from '../../src/core/textCache'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { suggestForDigitalPage, suggestForPicture } from '../../src/core/formFields/pageInput'
import type { Rect, Suggestion } from '../../src/core/formFields/detect'
import type { Gray } from '../../src/core/scan/raster'

const H = 842
/** pdf-lib draws with y up; the tests speak in text points (y down) like the suggestions. */
const up = (y: number) => H - y

async function readText(bytes: Uint8Array): Promise<PageText> {
  const task = getDocument({ data: bytes.slice() }), pdf = await task.promise
  const page = await pdf.getPage(1), viewport = page.getViewport({ scale: 1 })
  const fragments = searchFragments(await page.getTextContent(), viewport)
  await task.destroy()
  return pageText(0, fragments, { width: viewport.width, height: viewport.height })
}

async function suggest(bytes: Uint8Array, avoid: Rect[] = []) {
  const [page] = await inspectPages(bytes, 'original')
  return suggestForDigitalPage(page, await PDFDocument.load(bytes), await readText(bytes), avoid)
}

/** Within `tolerance` points on every side. */
const near = (rect: Rect, want: Rect, tolerance = 3) =>
  (['left', 'top', 'right', 'bottom'] as const).every(side => Math.abs(rect[side] - want[side]) <= tolerance)
const at = (found: Suggestion[], want: Rect, tolerance?: number) => found.filter(s => near(s.rect, want, tolerance))

function write(page: PDFPage, font: PDFFont, text: string, x: number, top: number, size = 11) {
  page.drawText(text, { x, y: up(top) - size * 0.8, size, font })
}
const line = (page: PDFPage, x0: number, x1: number, y: number) => page.drawLine({ start: { x: x0, y: up(y) }, end: { x: x1, y: up(y) }, thickness: 0.8 })
const box = (page: PDFPage, x: number, top: number, w: number, h: number) =>
  page.drawRectangle({ x, y: up(top + h), width: w, height: h, borderWidth: 0.8, borderColor: rgb(0, 0, 0) })

async function generatedForm() {
  const doc = await PDFDocument.create(), page = doc.addPage([595, H]), font = await doc.embedFont(StandardFonts.Helvetica)
  write(page, font, 'Antrag auf Mitgliedschaft', 60, 50, 16)
  write(page, font, 'Bitte füllen Sie dieses Formular vollständig aus und senden Sie es an die Geschäftsstelle zurück.', 60, 80, 9)
  // Lines to write on, with the caption before them.
  write(page, font, 'Name:', 60, 120); line(page, 130, 400, 132)
  write(page, font, 'Geburtsdatum:', 60, 150); line(page, 140, 300, 162)
  // Boxes to tick with the answer after them.
  write(page, font, 'Mitglied im Verein:', 60, 190)
  box(page, 170, 190, 10, 10); write(page, font, 'ja', 184, 190)
  box(page, 210, 190, 10, 10); write(page, font, 'nein', 224, 190)
  // A table: header row with captions, two empty rows.
  const cols = [60, 260, 360, 460], rows = [230, 250, 270, 290]
  for (const y of rows) line(page, cols[0], cols[3], y)
  for (const x of cols) page.drawLine({ start: { x, y: up(rows[0]) }, end: { x, y: up(rows[3]) }, thickness: 0.8 })
  write(page, font, 'Artikel', 64, 235, 10); write(page, font, 'Menge', 264, 235, 10); write(page, font, 'Preis', 364, 235, 10)
  // Underscores in the text.
  write(page, font, 'Ort: ____________________', 60, 330)
  // A table of contents line: dots that lead to a page number are no field.
  write(page, font, 'Kapitel 1 .................... 5', 60, 360)
  // Underlined text is no field.
  write(page, font, 'Wichtiger Hinweis', 60, 390); line(page, 60, 150, 402)
  return doc.save()
}

async function prose() {
  const doc = await PDFDocument.create(), page = doc.addPage([595, H]), font = await doc.embedFont(StandardFonts.Helvetica)
  const sentence = 'Der Verein fördert die Kultur in der Region und lädt alle Mitglieder herzlich zur Versammlung ein.'
  for (let i = 0; i < 30; i++) write(page, font, sentence, 60, 60 + i * 16, 10)
  page.drawRectangle({ x: 40, y: 40, width: 515, height: 762, borderWidth: 1, borderColor: rgb(0, 0, 0) })
  return doc.save()
}

describe('T39.4: suggestions on a digital form', () => {
  test('lines, boxes to tick, table cells and „____“ are found at their places with their captions', async () => {
    const found = await suggest(await generatedForm())
    const named = (name: string) => found.filter(s => s.name === name)

    const name = named('Name')
    expect(name).toHaveLength(1)
    expect(name[0]).toMatchObject({ field: 'text', source: 'line' })
    expect(near(name[0].rect, { left: 130, right: 400, top: 132 - 18, bottom: 132 })).toBe(true)
    expect(named('Geburtsdatum')).toHaveLength(1)
    expect(near(named('Geburtsdatum')[0].rect, { left: 140, right: 300, top: 162 - 18, bottom: 162 })).toBe(true)

    const yes = at(found, { left: 170, top: 190, right: 180, bottom: 200 }, 2)
    expect(yes).toHaveLength(1)
    expect(yes[0]).toMatchObject({ field: 'checkbox', name: 'ja' })
    expect(at(found, { left: 210, top: 190, right: 220, bottom: 200 }, 2)[0]).toMatchObject({ field: 'checkbox', name: 'nein' })

    // Four empty cells under the header; each named after its column.
    const cells = found.filter(s => s.source === 'cell')
    expect(cells.map(s => s.name).sort()).toEqual(['Artikel', 'Artikel', 'Menge', 'Menge', 'Preis', 'Preis'])
    expect(at(cells, { left: 260, top: 250, right: 360, bottom: 270 }, 3)[0].name).toBe('Menge')
    // The header cells hold their captions and are no fields.
    expect(at(found, { left: 60, top: 230, right: 260, bottom: 250 }, 3)).toEqual([])

    const place = named('Ort')
    expect(place).toHaveLength(1)
    expect(place[0].source).toBe('fill')

    // Nothing for the title, the sentence, the table of contents or the underlined words.
    expect(found.some(s => s.rect.top < 100)).toBe(false)
    expect(found.some(s => s.rect.top > 340)).toBe(false)
    expect(found).toHaveLength(2 + 2 + 6 + 1)
  })

  test('a table that is already filled in asks for nothing; a small caption over free room does', async () => {
    const doc = await PDFDocument.create(), page = doc.addPage([595, H]), font = await doc.embedFont(StandardFonts.Helvetica)
    // LibreOffice pads a row like this: about 10 pt stay free under every value.
    const rows = [['Artikel', 'Menge', 'Betrag'], ['Beratung', '2', '800,00 €']]
    rows.forEach((row, r) => row.forEach((value, c) => { box(page, 60 + c * 90, 100 + r * 23, 90, 23); write(page, font, value, 64 + c * 90, 102 + r * 23) }))
    // An amount alone is a value, however much room is left.
    box(page, 60, 200, 120, 40); write(page, font, '1.234,56', 64, 203)
    // Forms write the caption small at the top of the box.
    box(page, 60, 300, 200, 26); write(page, font, 'Familienname', 63, 302, 7)
    expect((await suggest(await doc.save())).map(s => s.name)).toEqual(['Familienname'])
  })

  test('no suggestions on running text, even inside a page frame', async () => {
    expect(await suggest(await prose())).toEqual([])
  })

  test('a place that has a field already is not suggested again', async () => {
    const found = await suggest(await generatedForm(), [{ left: 130, top: 116, right: 400, bottom: 132 }])
    expect(found.some(s => s.name === 'Name')).toBe(false)
  })
})

describe('T39.4: suggestions on a scan after „Text erkennen“', () => {
  /** A photographed form at 200 dpi: grey paper, thick, slightly broken lines, noise; the words come from (played) recognition. */
  function scan(): { picture: Gray; text: PageText } {
    const scale = 200 / 72, w = Math.round(595 * scale), h = Math.round(H * scale), data = new Uint8Array(w * h)
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < data.length; i++) data[i] = 225 + Math.floor(random() * 25)
    const ink = (x: number, y: number) => { const px = Math.round(x * scale), py = Math.round(y * scale); if (px >= 0 && py >= 0 && px < w && py < h) data[py * w + px] = 40 + Math.floor(random() * 40) }
    const hline = (x0: number, x1: number, y: number) => { for (let x = x0; x <= x1; x += 0.3) if (random() > 0.03) for (let t = -0.5; t <= 0.5; t += 0.35) ink(x, y + t + (x - x0) * 0.002) }
    const vline = (x: number, y0: number, y1: number) => { for (let y = y0; y <= y1; y += 0.3) for (let t = -0.5; t <= 0.5; t += 0.35) ink(x + t, y) }
    const square = (x: number, y: number, s: number) => { hline(x, x + s, y); hline(x, x + s, y + s); vline(x, y, y + s); vline(x + s, y, y + s) }
    // Letters: short strokes that are no lines.
    const letters = (x0: number, y: number, count: number) => { for (let i = 0; i < count; i++) { vline(x0 + i * 6, y, y + 7); hline(x0 + i * 6, x0 + i * 6 + 3, y + 3) } }
    letters(60, 113, 5); hline(130, 400, 125)
    letters(60, 183, 3); square(170, 183, 10); letters(184, 184, 2); square(210, 183, 10); letters(224, 184, 4)
    const cols = [60, 260, 460], rows = [230, 252, 274]
    for (const y of rows) hline(cols[0], cols[2], y)
    for (const x of cols) vline(x, rows[0], rows[2])
    letters(64, 237, 6); letters(264, 237, 5)
    const words = [
      { text: 'Name:', left: 60, top: 113, right: 90, bottom: 121 },
      { text: 'Rauchen:', left: 60, top: 183, right: 80, bottom: 191 },
      { text: 'ja', left: 184, top: 184, right: 194, bottom: 192 },
      { text: 'nein', left: 224, top: 184, right: 246, bottom: 192 },
      { text: 'Vorname', left: 64, top: 237, right: 100, bottom: 245 },
      { text: 'Telefon', left: 264, top: 237, right: 296, bottom: 245 },
    ]
    return { picture: { width: w, height: h, data }, text: { words, lines: [] } as unknown as PageText }
  }

  test('lines, boxes and cells are found in the picture and named by the recognized words', async () => {
    const [page] = await inspectPages(await prose(), 'original')
    const { picture, text } = scan()
    const found = suggestForPicture(page, picture, text, [])
    const tolerance = 4
    expect(at(found, { left: 130, top: 125 - 18, right: 400, bottom: 125 }, tolerance)[0]).toMatchObject({ field: 'text', name: 'Name' })
    expect(at(found, { left: 170, top: 183, right: 180, bottom: 193 }, tolerance)[0]).toMatchObject({ field: 'checkbox', name: 'ja' })
    expect(at(found, { left: 210, top: 183, right: 220, bottom: 193 }, tolerance)[0]).toMatchObject({ field: 'checkbox', name: 'nein' })
    expect(at(found, { left: 60, top: 252, right: 260, bottom: 274 }, tolerance)[0]).toMatchObject({ field: 'text', name: 'Vorname' })
    expect(at(found, { left: 260, top: 252, right: 460, bottom: 274 }, tolerance)[0]).toMatchObject({ field: 'text', name: 'Telefon' })
    expect(found).toHaveLength(5)
  })
})
