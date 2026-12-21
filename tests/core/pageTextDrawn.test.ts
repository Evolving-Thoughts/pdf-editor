// Codex r5 1 / Gemini r3 1: the search text stays exactly as pdf.js gives it by default (normalized before its bidi
// reordering, as the text layer reads it); the drawn reading only marks Latin ligatures.
import { expect, test } from 'vitest'
import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { resolve } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { openView } from './redactionEnv'

const hex = (text: string) => [...text].map(char => char.codePointAt(0)!.toString(16).padStart(4, '0').toUpperCase()).join('')

/** A page in Helvetica whose letters A, B, C … read as the given text through a ToUnicode map. */
async function mapped(lines: string[]): Promise<Uint8Array> {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const chars = [...new Set(lines.flatMap(line => [...line]))].filter(char => char !== ' ')
  if (chars.length > letters.length) throw new Error('too many characters')
  const code = new Map(chars.map((char, index) => [char, letters[index]]))
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
  lines.forEach((line, index) => page.drawText([...line].map(char => code.get(char) ?? ' ').join(''), { x: 60, y: 760 - index * 40, size: 16, font }))
  const saved = await PDFDocument.load(await doc.save())
  const cmap = ['/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Test def /CMapType 2 def',
    '1 begincodespacerange <00> <FF> endcodespacerange', `${chars.length + 1} beginbfchar`, '<20> <0020>',
    ...chars.map(char => `<${code.get(char)!.charCodeAt(0).toString(16).toUpperCase()}> <${hex(char)}>`),
    'endbfchar endcmap CMapName currentdict /CMap defineresource pop end end'].join('\n')
  for (const [, object] of saved.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')) object.set(PDFName.of('ToUnicode'), saved.context.register(saved.context.stream(cmap)))
  }
  return saved.save()
}

async function plainText(bytes: Uint8Array): Promise<string[]> {
  const task = getDocument({ data: bytes.slice(), standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/', verbosity: 0 }), doc = await task.promise
  try {
    const content = await (await doc.getPage(1)).getTextContent()
    return content.items.flatMap(item => 'str' in item && item.str ? [item.str] : [])
  } finally { await task.destroy() }
}

test('Hebrew presentation forms, an Arabic ligature, mixed right to left with Latin and numbers read exactly as pdf.js gives them by default', async () => {
  const bytes = await mapped([
    'שׁוֹבּלּ אַפּ',
    'مﻻم 12',
    'Herr שלום ﬁ 34',
    'ﻻا ﬁx AB 56',
  ])
  const view = await openView(bytes)
  try {
    const fragments = await view.text(0)
    expect(fragments.map(fragment => fragment.text)).toEqual(await plainText(bytes))
  } finally { await view.destroy() }
})
