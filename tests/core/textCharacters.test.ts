import { expect, test } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument } from 'pdf-lib'
import { furtherFontUrls } from '../../src/core/fonts'
import type { Textbox } from '../../src/core/model'
import { findTextIssues } from '../../src/core/pdf/preflight'
import { exportPdf } from './exportFixture'
import { serveFontFiles } from './fontFiles'

const loaded = serveFontFiles()
const box = (text: string, extra: Partial<Textbox> = {}): Textbox => ({ id: 'a', pageId: 'p0', x: 30, y: 300, text, font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false, ...extra })
async function lines(box: Textbox) {
  const doc = await PDFDocument.create(); doc.addPage([400, 400])
  const task = getDocument({ data: await exportPdf(await doc.save(), [box]), useSystemFonts: true })
  try {
    const items = (await (await (await task.promise).getPage(1)).getTextContent()).items.flatMap(item => 'str' in item ? [item] : [])
    const found = new Map<number, { text: string; left: number; right: number }>()
    for (const { str, transform, width } of items) {
      if (!str) continue
      const y = Math.round(transform[5] * 10) / 10, line = found.get(y)
      if (line) { line.text += str; line.right = transform[4] + width } else found.set(y, { text: str, left: transform[4], right: transform[4] + width })
    }
    return [...found.entries()].map(([y, line]) => ({ y, ...line }))
  } finally { await task.destroy() }
}

test('a combining mark and a narrow space are written as letter and space, and are nothing to ask about', async () => {
  const text = 'Mu\u0308ller 12\u202f€'
  expect(await findTextIssues([box(text)], [{ id: 'p0' }])).toEqual([])
  expect((await lines(box(text))).map(line => line.text)).toEqual(['Müller 12 €'])
  expect(loaded).toEqual([])
})

for (const font of ['helvetica', 'times', 'courier', 'noto-sans', 'noto-serif', 'carlito', 'lato', 'eb-garamond', 'roboto-mono', 'caveat'] as const)
  test(`„Łukasz Dvořák“ in ${font} is written whole, line by line, in the letters' own places`, async () => {
    const written = box('Łukasz Dvořák\nGrüße aus Łódź', { font, bold: true, underline: true, opacity: 0.5, color: '#ff0000' })
    expect(await findTextIssues([written], [{ id: 'p0' }])).toEqual([])
    const [first, second] = await lines(written)
    expect([first.text, second.text]).toEqual(['Łukasz Dvořák', 'Grüße aus Łódź'])
    expect([first.left, first.y, second.left]).toEqual([30, 300, 30])
    expect(second.y).toBeCloseTo(285.6, 1)
    // As wide as the same line with letters every font has.
    const [plain] = await lines({ ...written, text: 'Lukasz Dvorák' })
    expect(Math.abs(first.right - plain.right)).toBeLessThan(6)
  })

test('only the font files a text needs are loaded', async () => {
  await lines(box('Łukasz', { font: 'noto-serif' }))
  expect(loaded.filter(file => !/^(noto-serif)-latin(-ext)?-400-normal/.test(file))).toEqual([])
  expect(furtherFontUrls(box('☑', { font: 'zapfdingbats' }))).toEqual([])
})

test('a character no font has is still named before the export and replaced only then', async () => {
  expect((await findTextIssues([box('Ł 日')], [{ id: 'p0' }]))[0]).toMatchObject({ characters: ['日'], font: 'Helvetica', excerpt: 'Ł 日' })
  expect((await lines(box('Ł 日'))).map(line => line.text)).toEqual(['Ł ?'])
})
