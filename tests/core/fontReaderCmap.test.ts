// A symbolic TrueType subset (Word) with only a Mac cmap (1,0): fontkit re-encodes lookups in
// such a table as MacRoman, so 0xF000 + code became "?" and every code drew the "?" glyph.
import { expect, test } from 'vitest'
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib'
import { readFontDict } from '../../src/core/sourceText/fontReader'
import { readSfnt, writeSfnt } from '../../src/core/redaction/fontCleanSfnt'
import { minimalTrueType } from '../../scripts/fixtures/minimal-fonts.mjs'

const u16 = (v: number) => [(v >> 8) & 0xff, v & 0xff]

function program() {
  const sfnt = readSfnt(minimalTrueType()), tables = new Map(sfnt.tables)
  // (1,0) format 6 from code 63: "?" → glyph 2, A, B, C (65–67) → glyphs 4, 5, 6.
  const f6 = [...u16(6), ...u16(20), ...u16(0), ...u16(63), ...u16(5), ...[2, 0, 4, 5, 6].flatMap(u16)]
  tables.set('cmap', Uint8Array.from([...u16(0), ...u16(1), ...u16(1), ...u16(0), 0, 0, 0, 12, ...f6]))
  return writeSfnt(sfnt.version, tables)
}

test('a symbolic subset with a Mac cmap draws each code with its own glyph, not the "?" glyph', async () => {
  const doc = await PDFDocument.create()
  const file = doc.context.register(doc.context.stream(program()))
  const descriptor = doc.context.obj({ Type: 'FontDescriptor', FontName: 'ABCDEF+Mini', Flags: 4, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80, FontFile2: file })
  const dict = doc.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'ABCDEF+Mini', FirstChar: 65, LastChar: 67, Widths: [600, 600, 600], Encoding: 'WinAnsiEncoding', FontDescriptor: doc.context.register(descriptor) }) as PDFDict
  const font = await readFontDict(dict, 'F1')
  expect(font.boxes?.get(65)).toEqual([40, 0, 560, 700])
  expect(font.boxes?.get(67)).toEqual([60, 0, 540, 700])
  expect(new Set([65, 66, 67].map(c => font.outline?.(c))).size).toBe(3)
})

test('Differences count on after each name, also past an out-of-range start (as PDF.js reads them)', async () => {
  const doc = await PDFDocument.create(), { context } = doc
  const encoding = context.obj({ Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [-1, PDFName.of('a'), PDFName.of('B')] })
  const dict = context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', FirstChar: 0, LastChar: 0, Widths: [667], Encoding: encoding }) as PDFDict
  const font = await readFontDict(dict, 'F1')
  expect(font.decode.get(0)).toBe('B')
})
