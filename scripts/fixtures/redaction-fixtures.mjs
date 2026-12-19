// T26.1: test cases R1–R35 (R35 from T26.2b) of docs/t26-precise-redaction-and-fixes.md (Teil A)
// as PDFs, built with pdf-lib and minimal fonts made in code. Nothing is
// downloaded. Each case carries its areas (page points as in `Redaction`:
// display coordinates, origin bottom left), the canary texts/codes a remover
// would read under the areas, and what the verifier must report on the
// unprotected file (the original with a black bar painted over each area).
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFNumber, PDFDict, StandardFonts, decodePDFRawStream } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { readFileSync } from 'node:fs'
import { minimalCff, minimalType1, minimalTrueType, minimalOpenTypeCff, cff2OpenType, MINIMAL_GLYPHS } from './minimal-fonts.mjs'

const SANS = 'node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'
const JPEG = Uint8Array.from(Buffer.from(readFileSync('tests/imageFixtures.js', 'utf8').match(/JPEG_DATA_URL = 'data:image\/jpeg;base64,([^']+)'/)[1], 'base64'))
const A4 = [595, 842]
const HELV_ASC = 0.718, HELV_DESC = -0.207
const bytesOf = text => Uint8Array.from(text, c => c.charCodeAt(0) & 255)

async function create() { const doc = await PDFDocument.create(); doc.registerFontkit(fontkit); return doc }
function stream(doc, content, dict = {}) { return doc.context.register(doc.context.flateStream(typeof content === 'string' ? bytesOf(content) : content, dict)) }
function rawPage(doc, content, resources = {}, size = A4) {
  const page = doc.addPage(size)
  page.node.set(PDFName.of('Resources'), doc.context.obj(resources))
  page.node.set(PDFName.of('Contents'), stream(doc, content))
  return page
}
/** An area around a text run of a simple font: [x, x + width] × [descent, ascent] plus a small margin. */
const around = (pageIndex, x, y, width, size, { asc = HELV_ASC, desc = HELV_DESC, pad = 0.5, fill = 'black' } = {}) =>
  ({ pageIndex, x: x - pad, y: y + desc * size - pad, width: width + 2 * pad, height: (asc - desc) * size + 2 * pad, fill })
const rect = (pageIndex, x, y, width, height, fill = 'black') => ({ pageIndex, x, y, width, height, fill })
function grayImage(doc, w, h, pixel, extra = {}) {
  const data = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = pixel(i, j)
  return stream(doc, data, { Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...extra })
}
async function finish(doc, options) { return new Uint8Array(await doc.save({ useObjectStreams: false, ...options })) }
async function reload(bytes, edit) { const doc = await PDFDocument.load(bytes, { updateMetadata: false }); await edit(doc); return finish(doc) }
const helveticaWidth = async () => { const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica); return (text, size) => f.widthOfTextAtSize(text, size) }

// ---------- fonts built by hand ----------
function minimalWidths() { const w = new Array(256).fill(0); for (const [code, i] of Object.entries({ 32: 1, 49: 2, 55: 3, 65: 4, 66: 5, 67: 6 })) w[code] = MINIMAL_GLYPHS[i].width; return w.slice(32, 68) }
function type1cFont(doc, { encoding = 'WinAnsiEncoding', charSet } = {}) {
  const file = stream(doc, minimalCff(), { Subtype: 'Type1C' })
  const descriptor = doc.context.obj({ Type: 'FontDescriptor', FontName: 'MinimalCFF', Flags: 32, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80, FontFile3: file, ...(charSet ? { CharSet: PDFString.of(charSet) } : {}) })
  return doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'MinimalCFF', FirstChar: 32, LastChar: 67, Widths: minimalWidths(), Encoding: encoding, FontDescriptor: doc.context.register(descriptor) }))
}
function cidCffFont(doc) {
  const file = stream(doc, minimalCff({ cid: true, name: 'MinimalCID' }), { Subtype: 'CIDFontType0C' })
  const descriptor = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'MinimalCID', Flags: 4, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80, FontFile3: file }))
  const cid = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'MinimalCID', CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: descriptor, DW: 500, W: [0, MINIMAL_GLYPHS.map(g => g.width)] }))
  return doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'MinimalCID', Encoding: 'Identity-H', DescendantFonts: [cid] }))
}
function type1Font(doc) {
  const program = minimalType1()
  const file = stream(doc, program.bytes, { Length1: program.length1, Length2: program.length2, Length3: program.length3 })
  const descriptor = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'MinimalType1', Flags: 32, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80, FontFile: file }))
  return doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'MinimalType1', FirstChar: 32, LastChar: 67, Widths: minimalWidths(), Encoding: 'WinAnsiEncoding', FontDescriptor: descriptor }))
}
/** Simple fonts with an sfnt program: TrueType (FontFile2) or the CFF in an OpenType wrapper (FontFile3 /OpenType). */
function sfntSimpleFont(doc, kind) {
  const trueType = kind === 'TrueType', name = trueType ? 'MinimalTT' : 'MinimalOTF'
  const file = trueType ? stream(doc, minimalTrueType()) : stream(doc, minimalOpenTypeCff(), { Subtype: 'OpenType' })
  const descriptor = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: name, Flags: 32, FontBBox: [0, 0, 600, 700], ItalicAngle: 0, Ascent: 700, Descent: 0, CapHeight: 700, StemV: 80, [trueType ? 'FontFile2' : 'FontFile3']: file }))
  return doc.context.register(doc.context.obj({ Type: 'Font', Subtype: trueType ? 'TrueType' : 'Type1', BaseFont: name, FirstChar: 32, LastChar: 67, Widths: minimalWidths(), Encoding: 'WinAnsiEncoding', FontDescriptor: descriptor }))
}
/** Type3 font with rectangle glyphs; `bad` makes the glyph geometry unreadable (zero FontBBox, paint beyond the advance). */
function type3Font(doc, { bad = false } = {}) {
  const procs = {}, names = ['A', 'B', 'C', 'one', 'seven', 'space']
  for (const name of names) procs[name] = stream(doc, name === 'space' ? '250 0 d0' : bad ? '500 0 d0 0 0 1200 700 re f' : `500 0 0 0 450 700 d1 50 0 ${name === 'seven' ? '400 700 re f 100 300 m 300 300 l 300 400 l h f' : '350 700 re f'}`)
  return doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: bad ? [0, 0, 0, 0] : [0, 0, 500, 700], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: procs, Encoding: { Type: 'Encoding', Differences: [32, 'space', 49, 'one', 55, 'seven', 65, 'A', 'B', 'C'] }, FirstChar: 32, LastChar: 67, Widths: [250, ...new Array(16).fill(0), 500, ...new Array(5).fill(0), 500, ...new Array(9).fill(0), 500, 500, 500], Resources: {} }))
}

// ---------- the cases ----------
const cases = []
const add = (id, title, build) => cases.push({ id, title, build })

add('R1', 'Helvetica, Wort mitten in der Zeile (Tj)', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const line = 'Mieterin Erika Mustermann wohnt hier.'
  rawPage(doc, `BT /F1 12 Tf 72 700 Td (${line}) Tj ET BT /F1 12 Tf 72 680 Td (Zweite Zeile bleibt lesbar.) Tj ET`, { Font: { F1: f.ref } })
  return { doc, areas: [around(0, 72 + w('Mieterin Erika ', 12), 700, w('Mustermann', 12), 12)], canaries: { texts: ['Mustermann'] }, unprotected: ['glyph', 'canary'] }
})
add('R2', 'TJ mit Kerning-Zahlen, Bereich über drei Glyphen', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const start = 72 + w('Konto: ', 12) + 0.24 // -20 kerning before "to: " moves 0.24 pt to the right
  const width = w('QXZ', 12) + (15 - 25) / 1000 * 12
  rawPage(doc, 'BT /F1 12 Tf 72 700 Td [(Kon) -20 (to: ) (Q) -15 (X) 25 (Z) -10 ( Ende)] TJ ET', { Font: { F1: f.ref } })
  return { doc, areas: [around(0, start, 700, width + 0.12, 12)], canaries: { texts: ['QXZ'] }, unprotected: ['glyph', 'canary'] }
})
add('R3', 'Tc, Tw, Tz 80 %, Ts hochgestellt', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const advance = text => [...text].reduce((x, c) => x + (w(c, 12) + 1.5 + (c === ' ' ? 4 : 0)) * 0.8, 0)
  const x = 72 + advance('Wort eins ')
  rawPage(doc, 'BT /F1 12 Tf 1.5 Tc 4 Tw 80 Tz 72 650 Td (Wort eins ) Tj 5 Ts (hoch) Tj 0 Ts ( Wort zwei) Tj ET', { Font: { F1: f.ref } })
  const area = around(0, x, 655, advance('hoch'), 12)
  return { doc, areas: [area], canaries: { texts: ['hoch'] }, unprotected: ['glyph', 'canary'] }
})
add('R4', 'Gedrehte Textmatrix 30°; Seite mit /Rotate 90', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  rawPage(doc, 'BT /F1 14 Tf 0.866025 0.5 -0.5 0.866025 150 500 Tm (Geheimwort) Tj ET BT /F1 12 Tf 72 300 Td (Bleibt stehen) Tj ET', { Font: { F1: f.ref } })
  const len = w('Geheimwort', 14), c = 0.866025, s = 0.5
  const pts = [[0, HELV_DESC * 14], [len, HELV_DESC * 14], [0, HELV_ASC * 14], [len, HELV_ASC * 14]].map(([x, y]) => [150 + c * x - s * y, 500 + s * x + c * y])
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
  const turned = rawPage(doc, 'BT /F1 12 Tf 100 400 Td (Querformat Geheim) Tj ET', { Font: { F1: f.ref } })
  turned.setRotation({ type: 'degrees', angle: 90 })
  // Rotate 90: display x = user y, display y = 595 - user x.
  const ux = 100 + w('Querformat ', 12), uw = w('Geheim', 12)
  return {
    doc,
    areas: [rect(0, Math.min(...xs) - 0.5, Math.min(...ys) - 0.5, Math.max(...xs) - Math.min(...xs) + 1, Math.max(...ys) - Math.min(...ys) + 1),
      rect(1, 400 + HELV_DESC * 12 - 0.5, 595 - (ux + uw) - 0.5, (HELV_ASC - HELV_DESC) * 12 + 1, uw + 1)],
    canaries: { texts: ['Geheimwort', 'Geheim'] }, unprotected: ['glyph', 'canary'],
  }
})
async function notoLine(doc, text, word, { x = 72, y = 700, size = 12, page } = {}) {
  const font = await doc.embedFont(readFileSync(SANS), { subset: true })
  const target = page ?? doc.addPage(A4)
  target.drawText(text, { x, y, size, font })
  const start = x + font.widthOfTextAtSize(text.slice(0, text.indexOf(word)), size)
  return { font, page: target, area: around(doc.getPages().indexOf(target), start, y, font.widthOfTextAtSize(word, size), size, { asc: 1.07, desc: -0.3 }), codes: font.encodeText(word).asBytes() }
}
add('R5', 'Type0/Identity-H, Teilschrift mit ToUnicode', async () => {
  const doc = await create(), line = await notoLine(doc, 'Kontonummer Geheimzahl Ende', 'Geheimzahl')
  return { doc, areas: [line.area], canaries: { texts: ['Geheimzahl'], codes: [line.codes] }, unprotected: ['glyph', 'canary'] }
})
add('R6', 'Schrift ohne ToUnicode', async () => {
  const doc = await create(), line = await notoLine(doc, 'Ohne Zuordnung Codewort', 'Codewort')
  return { doc, areas: [line.area], canaries: { texts: [], codes: [line.codes] }, unprotected: ['glyph', 'canary'], after: 'toUnicode' }
})
add('R7', 'Type3-Schrift mit nicht sicher lesbarer Glyphenlage', async () => {
  const doc = await create(), t3 = type3Font(doc, { bad: true })
  rawPage(doc, 'BT /T3 20 Tf 72 600 Td (AB7AB) Tj ET BT /T3 20 Tf 72 500 Td (C1 ) Tj ET', { Font: { T3: t3 } })
  return { doc, areas: [rect(0, 91.5, 595, 11, 20)], canaries: { texts: [] }, unprotected: ['glyph'], fallback: 'type3-geometry' }
})
add('R8', 'Gescannte Seite mit unsichtbarer OCR-Schicht (Tr 3)', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const line = 'Rechnung Nummer 98765 vom Mai', x0 = 72 + w('Rechnung Nummer ', 12), x1 = x0 + w('98765', 12)
  // 1 px = 2 pt; dark bars where the words are.
  const scan = grayImage(doc, 298, 421, (i, j) => { const y = 842 - (j + 0.5) * 2, x = (i + 0.5) * 2; return y > 699 && y < 709 && x > 72 && x < 72 + w(line, 12) && Math.floor(x / 3) % 2 ? 30 : 245 })
  rawPage(doc, `q 595 0 0 842 0 0 cm /Scan Do Q BT 3 Tr /F1 12 Tf 72 700 Td (${line}) Tj ET`, { Font: { F1: f.ref }, XObject: { Scan: scan } })
  return { doc, areas: [around(0, x0, 700, x1 - x0, 12)], canaries: { texts: ['98765'] }, unprotected: ['glyph', 'image', 'canary'] }
})
add('R9', 'Weiß auf weiß, außerhalb eines Clips, unter einem Bild, ausgeblendete Ebene', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  // The layer name stays visible in a viewer's layer list, so it must not equal a canary.
  const ocg = doc.context.register(doc.context.obj({ Type: 'OCG', Name: PDFString.of('Ebene eins') }))
  doc.catalog.set(PDFName.of('OCProperties'), doc.context.obj({ OCGs: [ocg], D: { OFF: [ocg], ON: [], Order: [ocg] } }))
  const cover = grayImage(doc, 4, 4, () => 200)
  const content = [
    '1 g BT /F1 12 Tf 72 700 Td (Weiss Unsichtbar) Tj ET 0 g',
    'q 0 0 10 10 re W n BT /F1 12 Tf 72 600 Td (Geclippt Versteckt) Tj ET Q',
    'BT /F1 12 Tf 72 500 Td (Unter Bild Verborgen) Tj ET q 200 0 0 20 60 495 cm /Cover Do Q',
    '/OC /oc1 BDC BT /F1 12 Tf 72 400 Td (Ebene Ausgeblendet) Tj ET EMC',
  ].join('\n')
  rawPage(doc, content, { Font: { F1: f.ref }, XObject: { Cover: cover }, Properties: { oc1: ocg } })
  return {
    doc,
    areas: [around(0, 72 + w('Weiss ', 12), 700, w('Unsichtbar', 12), 12), around(0, 72 + w('Geclippt ', 12), 600, w('Versteckt', 12), 12),
      around(0, 72 + w('Unter Bild ', 12), 500, w('Verborgen', 12), 12), around(0, 72 + w('Ebene ', 12), 400, w('Ausgeblendet', 12), 12)],
    canaries: { texts: ['Unsichtbar', 'Versteckt', 'Verborgen', 'Ausgeblendet'] }, unprotected: ['glyph', 'image', 'canary'],
  }
})
add('R10', 'Form-XObject mit Text, nur auf dieser Seite', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const form = stream(doc, 'BT /F1 12 Tf 0 10 Td (Formular Innen Geheimnis) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { F1: f.ref } } })
  rawPage(doc, 'q 1 0 0 1 72 600 cm /Fm1 Do Q BT /F1 12 Tf 72 560 Td (Seite selbst) Tj ET', { Font: { F1: f.ref }, XObject: { Fm1: form } })
  return { doc, areas: [around(0, 72 + w('Formular Innen ', 12), 610, w('Geheimnis', 12), 12)], canaries: { texts: ['Geheimnis'] }, unprotected: ['glyph', 'canary'] }
})
add('R11', 'Form-XObject und Bild auch auf einer anderen Seite', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const image = grayImage(doc, 8, 8, (i, j) => (i + j) % 2 ? 40 : 220)
  const form = stream(doc, 'BT /F1 12 Tf 0 30 Td (Geteilter Briefkopf) Tj ET q 40 0 0 20 0 0 cm /Logo Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 50], Resources: { Font: { F1: f.ref }, XObject: { Logo: image } } })
  for (const label of ['Seite eins', 'Seite zwei']) rawPage(doc, `q 1 0 0 1 72 700 cm /Head Do Q BT /F1 12 Tf 72 650 Td (${label}) Tj ET`, { Font: { F1: f.ref }, XObject: { Head: form } })
  // The words stay visible on page 2: a caller must not use them as canaries.
  return { doc, areas: [around(0, 72 + w('Geteilter ', 12), 730, w('Briefkopf', 12), 12), rect(0, 70, 698, 30, 24)], canaries: { texts: [] }, unprotected: ['glyph', 'image'] }
})
add('R12', 'Inline-Bild im Bereich', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica)
  const content = new Uint8Array([...bytesOf('BT /F1 12 Tf 72 650 Td (Neben dem Bild) Tj ET q 40 0 0 20 72 600 cm BI /W 2 /H 1 /CS /G /BPC 8 ID '), 0x10, 0xf0, ...bytesOf(' EI Q')])
  rawPage(doc, content, { Font: { F1: f.ref } })
  return { doc, areas: [rect(0, 70, 598, 44, 24)], canaries: { texts: [] }, unprotected: ['inline-image'], fallback: 'inline-image' }
})
add('R13', 'Bilder Flate RGB, DCT, CMYK, Indexed, mit SMask', async () => {
  const doc = await create(), n = 40
  const pixels = (channels, f) => { const d = new Uint8Array(n * n * channels); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let k = 0; k < channels; k++) d[(j * n + i) * channels + k] = f(i, j, k); return d }
  const img = (data, extra) => stream(doc, data, { Type: 'XObject', Subtype: 'Image', Width: n, Height: n, BitsPerComponent: 8, ...extra })
  const rgb = img(pixels(3, (i, j, k) => [i * 6, j * 6, 128][k]), { ColorSpace: 'DeviceRGB' })
  const cmyk = img(pixels(4, (i, j, k) => [i * 6, 0, j * 6, 20][k]), { ColorSpace: 'DeviceCMYK' })
  const palette = PDFHexString.of('ff0000' + '00ff00' + '0000ff' + 'ffffff')
  const indexed = img(pixels(1, (i, j) => (i + j) % 4), { ColorSpace: doc.context.obj(['Indexed', 'DeviceRGB', 3, palette]) })
  const alpha = img(pixels(1, i => i * 6), { ColorSpace: 'DeviceGray' })
  const masked = img(pixels(3, () => 90), { ColorSpace: 'DeviceRGB', SMask: alpha })
  const jpeg = await doc.embedJpg(JPEG)
  const content = ['q 100 0 0 100 50 650 cm /Rgb Do Q', 'q 100 0 0 100 200 650 cm /Jpg Do Q', 'q 100 0 0 100 350 650 cm /Cmyk Do Q', 'q 100 0 0 100 50 450 cm /Idx Do Q', 'q 100 0 0 100 200 450 cm /Masked Do Q'].join('\n')
  rawPage(doc, content, { XObject: { Rgb: rgb, Jpg: jpeg.ref, Cmyk: cmyk, Idx: indexed, Masked: masked } })
  return { doc, areas: [rect(0, 120, 700, 60, 30), rect(0, 270, 700, 60, 30), rect(0, 420, 700, 60, 30), rect(0, 120, 500, 60, 30), rect(0, 270, 500, 60, 30)], canaries: { texts: [] }, unprotected: ['image'] }
})
add('R14', 'JBIG2- und JPX-Bild im Bereich', async () => {
  const doc = await create()
  // Only the image filter itself: flateStream would put FlateDecode in front.
  const image = (data, extra) => doc.context.register(doc.context.stream(data, { Type: 'XObject', Subtype: 'Image', Width: 16, Height: 16, ...extra }))
  const jbig2 = image(Uint8Array.of(0, 0, 0, 0, 0x30, 0, 1), { ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'JBIG2Decode' })
  const jpx = image(Uint8Array.of(0, 0, 0, 12, 0x6a, 0x50, 0x20, 0x20), { Filter: 'JPXDecode' })
  rawPage(doc, 'q 100 0 0 100 72 600 cm /J2 Do Q q 100 0 0 100 300 600 cm /Jpx Do Q', { XObject: { J2: jbig2, Jpx: jpx } })
  return { doc, areas: [rect(0, 100, 620, 40, 40), rect(0, 330, 620, 40, 40)], canaries: { texts: [] }, unprotected: ['image'], fallback: 'image-filter' }
})
add('R15', 'Unterschrift als Vektorpfade quer durch den Bereich', async () => {
  const doc = await create()
  rawPage(doc, '2 w 1 J 100 600 m 150 650 200 550 250 600 c 300 650 350 550 400 600 c S 120 580 m 380 620 l S')
  return { doc, areas: [rect(0, 200, 560, 100, 80)], canaries: { texts: [] }, unprotected: ['path'] }
})
add('R16', 'Tabelle: Linien, gefüllte re-Zellen, Freiformfläche über die Grenze', async () => {
  const doc = await create()
  rawPage(doc, ['0.9 g 72 500 128 20 re f 200 500 200 20 re f', '0 G 0.5 w 72 500 m 400 500 l S 72 520 m 400 520 l S 200 480 m 200 540 l S', '0.5 g 300 450 m 380 450 l 340 530 l h f'].join('\n'))
  return { doc, areas: [rect(0, 180, 490, 140, 40)], canaries: { texts: [] }, unprotected: ['path'], fallback: 'filled-path-crossing' }
})
add('R17', 'Muster und Schattierung im Bereich', async () => {
  const doc = await create()
  const fn = doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 })
  const shading = doc.context.register(doc.context.obj({ ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [72, 600, 272, 600], Function: fn, Extend: [true, true] }))
  const pattern = doc.context.register(doc.context.obj({ Type: 'Pattern', PatternType: 2, Shading: shading }))
  rawPage(doc, 'q 72 600 200 100 re W n /Sh1 sh Q /Pattern cs /P1 scn 300 600 100 100 re f', { Shading: { Sh1: shading }, Pattern: { P1: pattern } })
  return { doc, areas: [rect(0, 150, 620, 60, 40), rect(0, 320, 620, 60, 40)], canaries: { texts: [] }, unprotected: ['shading', 'pattern'], fallback: 'pattern-or-shading' }
})
add('R18', 'Link, Notiz und Formularfeld mit Wert im Bereich; Feld außerhalb', async () => {
  const doc = await create(), page = doc.addPage(A4)
  const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, 700, 172, 715], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('https://example.invalid/geheimlink') } }))
  const note = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [72, 650, 92, 670], Contents: PDFString.of('Notiz Geheim') }))
  page.node.addAnnot(link); page.node.addAnnot(note)
  const form = doc.getForm(), inside = form.createTextField('innen'), outside = form.createTextField('aussen')
  inside.setText('Feldwert Geheim'); inside.addToPage(page, { x: 72, y: 580, width: 200, height: 24 })
  outside.setText('Bleibt'); outside.addToPage(page, { x: 72, y: 400, width: 200, height: 24 })
  return { doc, areas: [rect(0, 70, 640, 220, 80), rect(0, 70, 575, 210, 32)], canaries: { texts: ['Notiz Geheim', 'Feldwert Geheim', 'geheimlink'] }, unprotected: ['annotation', 'glyph', 'path', 'canary'] }
})
add('R19', 'Getaggtes PDF mit ActualText und Figur-Alt im Bereich', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const image = grayImage(doc, 8, 8, (i, j) => (i * j) % 255)
  const content = ['/P <</MCID 0>> BDC BT /F1 12 Tf 72 700 Td (Sichtbar ) Tj ET EMC',
    `/Span <</MCID 1 /ActualText (Ersatztext Geheim)>> BDC BT /F1 12 Tf ${72 + w('Sichtbar ', 12)} 700 Td (Abk) Tj ET EMC`,
    '/Figure <</MCID 2 /Alt (Foto Geheimperson)>> BDC q 100 0 0 50 72 600 cm /Im1 Do Q EMC'].join('\n')
  const page = rawPage(doc, content, { Font: { F1: f.ref }, XObject: { Im1: image } })
  page.node.set(PDFName.of('StructParents'), PDFNumber.of(0))
  const root = doc.context.nextRef(), docElem = doc.context.nextRef()
  const kid = (type, mcid, extra) => doc.context.register(doc.context.obj({ Type: 'StructElem', S: type, P: docElem, Pg: page.ref, K: mcid, ...extra }))
  const kids = [kid('P', 0, {}), kid('Span', 1, { ActualText: PDFString.of('Ersatztext Geheim') }), kid('Figure', 2, { Alt: PDFString.of('Foto Geheimperson') })]
  doc.context.assign(docElem, doc.context.obj({ Type: 'StructElem', S: 'Document', P: root, K: kids }))
  doc.context.assign(root, doc.context.obj({ Type: 'StructTreeRoot', K: docElem, ParentTree: { Nums: [0, kids] } }))
  doc.catalog.set(PDFName.of('StructTreeRoot'), root)
  doc.catalog.set(PDFName.of('MarkInfo'), doc.context.obj({ Marked: true }))
  return { doc, areas: [around(0, 72 + w('Sichtbar ', 12), 700, w('Abk', 12), 12), rect(0, 70, 598, 104, 54)], canaries: { texts: ['Abk', 'Ersatztext Geheim', 'Foto Geheimperson'] }, unprotected: ['glyph', 'image', 'canary'] }
})
add('R20', 'Lesezeichen-Titel und Dokument-Info enthalten den geschwärzten Text', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const page = rawPage(doc, 'BT /F1 12 Tf 72 700 Td (Vertraulich: Projekt Falke) Tj ET', { Font: { F1: f.ref } })
  doc.setTitle('Bericht Projekt Falke'); doc.setSubject('Projekt Falke'); doc.setKeywords(['Projekt Falke'])
  const outlines = doc.context.nextRef(), item = doc.context.register(doc.context.obj({ Title: PDFHexString.fromText('Kapitel Projekt Falke'), Parent: outlines, Dest: [page.ref, 'Fit'] }))
  doc.context.assign(outlines, doc.context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }))
  doc.catalog.set(PDFName.of('Outlines'), outlines)
  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Projekt Falke</rdf:li></rdf:Alt></dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' })))
  return { doc, areas: [around(0, 72 + w('Vertraulich: ', 12), 700, w('Projekt Falke', 12), 12)], canaries: { texts: ['Projekt Falke'] }, unprotected: ['glyph', 'canary'] }
})
add('R21', 'Seite mit eingebettetem Vorschaubild /Thumb', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const page = rawPage(doc, 'BT /F1 12 Tf 72 700 Td (Vorschau zeigt Kennwort) Tj ET', { Font: { F1: f.ref } })
  page.node.set(PDFName.of('Thumb'), doc.context.register(doc.context.stream(new Uint8Array(12 * 17).fill(128), { Width: 12, Height: 17, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })))
  return { doc, areas: [around(0, 72 + w('Vorschau zeigt ', 12), 700, w('Kennwort', 12), 12)], canaries: { texts: ['Kennwort'] }, unprotected: ['glyph', 'thumbnail', 'canary'] }
})
add('R22', 'Einzige „7“ des Dokuments im Bereich (TrueType)', async () => {
  const doc = await create(), line = await notoLine(doc, 'Kennung 4172 Code', '4172')
  const second = doc.addPage(A4); second.drawText('Seite zwei mit 1 2 4 ohne die Ziffer', { x: 72, y: 700, size: 12, font: line.font })
  return { doc, areas: [line.area], canaries: { texts: ['4172'], codes: [line.codes] }, unprotected: ['glyph', 'canary'], cleaned: ['seven'] }
})
async function minimalFontPages(doc, fonts) {
  // fonts: [{ key, ref, cid }]; page 1 shows "AB 7 C" (the 7 inside the area), page 2 "CBA 1".
  const hex = text => [...text].map(c => ({ ' ': 1, 1: 2, 7: 3, A: 4, B: 5, C: 6 })[c].toString(16).padStart(4, '0')).join('')
  const show = (font, text) => font.cid ? `<${hex(text)}> Tj` : `(${text}) Tj`
  const resources = { Font: Object.fromEntries(fonts.map(f => [f.key, f.ref])) }
  const lines = (text, row0) => fonts.map((f, i) => `BT /${f.key} 20 Tf 72 ${row0 - 40 * i} Td ${show(f, text)} ET`).join('\n')
  rawPage(doc, lines('AB 7 C', 700), resources)
  rawPage(doc, lines('CBA 1', 700), resources)
  // "AB " = 600 + 600 + 250 at 20 pt = 29 pt; "7" is 10 pt wide.
  return fonts.map((f, i) => rect(0, 72 + 29 - 0.5, 700 - 40 * i - 0.5, 11, 15))
}
add('R23', 'CFF (Type1C) und CIDFontType0C mit lokalen und globalen Subroutinen', async () => {
  const doc = await create()
  const areas = await minimalFontPages(doc, [{ key: 'C1', ref: type1cFont(doc) }, { key: 'C2', ref: cidCffFont(doc), cid: true }])
  return { doc, areas, canaries: { texts: [] }, unprotected: ['glyph'], cleaned: ['seven'] }
})
add('R24', 'Inhaltsstrom > 512 KB; unbekannter Operator', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const rows = ['BT /F1 12 Tf 72 700 Td (Grosser Strom Geheimtext) Tj ET']
  for (let i = 0, length = rows[0].length; length < 540 * 1024; i++) { const row = `0.1 w ${20 + (i % 500)} 20 m ${20 + (i % 500)} 40 l S`; rows.push(row); length += row.length + 1 }
  rawPage(doc, rows.join('\n'), { Font: { F1: f.ref } })
  rawPage(doc, 'BT /F1 12 Tf 72 700 Td (Unbekannt Sonderwort) Tj ET 1 2 3 xyz', { Font: { F1: f.ref } })
  return { doc, areas: [around(0, 72 + w('Grosser Strom ', 12), 700, w('Geheimtext', 12), 12), around(1, 72 + w('Unbekannt ', 12), 700, w('Sonderwort', 12), 12)], canaries: { texts: ['Geheimtext', 'Sonderwort'] }, unprotected: ['glyph', 'unreadable', 'canary'], fallback: 'content-too-large / unknown-operator' }
})
add('R25', 'Ergänzungen: Textfeld im Bereich (eingebrannt), Unterschrift außerhalb', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  // The textbox as exportPageDocument burns it in; the signature stays an addition in the app (T26.4).
  rawPage(doc, 'BT /F1 12 Tf 72 700 Td (Name:) Tj ET BT /F1 12 Tf 120 700 Td (Erika Beispiel) Tj ET 1 w 72 600 m 120 620 l 160 600 l S', { Font: { F1: f.ref } })
  return { doc, areas: [around(0, 120, 700, w('Erika Beispiel', 12), 12)], canaries: { texts: ['Erika Beispiel'] }, unprotected: ['glyph', 'canary'], additions: { textbox: { pageIndex: 0, x: 120, y: 700, text: 'Erika Beispiel' }, signature: { pageIndex: 0, x: 72, y: 600, width: 88, height: 20 } } }
})
add('R26', 'Größe: Textseite mit drei Bereichen', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const lines = ['Sehr geehrte Frau Albrecht,', 'Ihre Kundennummer 55120 ist hinterlegt.', 'Wir buchen am Montag ab.', 'Mit freundlichen Gruessen']
  rawPage(doc, lines.map((l, i) => `BT /F1 12 Tf 72 ${700 - 18 * i} Td (${l}) Tj ET`).join('\n'), { Font: { F1: f.ref } })
  const at = (row, word) => around(0, 72 + w(lines[row].slice(0, lines[row].indexOf(word)), 12), 700 - 18 * row, w(word, 12), 12)
  return { doc, areas: [at(0, 'Albrecht'), at(1, '55120'), at(2, 'Montag')], canaries: { texts: ['Albrecht', '55120', 'Montag'] }, unprotected: ['glyph', 'canary'] }
})
add('R27', 'IBAN aus der Critique über zwei Seiten', async () => {
  const doc = await create(), f = await doc.embedFont(StandardFonts.Helvetica), w = await helveticaWidth()
  const iban = 'DE89 3704 0044 0532 0130 00', areas = []
  for (let p = 0; p < 2; p++) {
    rawPage(doc, `BT /F1 12 Tf 72 700 Td (IBAN: ${iban}) Tj ET BT /F1 12 Tf 72 680 Td (Kontoinhaberin: Weber) Tj ET`, { Font: { F1: f.ref } })
    areas.push(around(p, 72 + w('IBAN: ', 12), 700, w(iban, 12), 12))
  }
  return { doc, areas, canaries: { texts: [iban] }, unprotected: ['glyph', 'canary'] }
})
add('R29', 'Type1 (eexec): einzige „7“ im Bereich', async () => {
  const doc = await create(), areas = await minimalFontPages(doc, [{ key: 'T1', ref: type1Font(doc) }])
  return { doc, areas, canaries: { texts: [] }, unprotected: ['glyph'], cleaned: ['seven'] }
})
add('R30', 'Type3-Schrift: „7“ nur im Bereich', async () => {
  const doc = await create(), areas = await minimalFontPages(doc, [{ key: 'T3', ref: type3Font(doc) }])
  return { doc, areas: areas.map(a => ({ ...a, x: 72 + (500 + 500 + 250) / 1000 * 20 - 0.5 })), canaries: { texts: [] }, unprotected: ['glyph'], cleaned: ['seven'] }
})
add('R31', 'Schrift von vier Seiten geteilt, Seite 3 fällt aufs Bild zurück', async () => {
  const doc = await create(), font = await doc.embedFont(readFileSync(SANS), { subset: true })
  const texts = ['Seite eins 1 2', 'Seite zwei 4 5', 'Seite drei 7 hier', 'Seite vier 6 8']
  for (const text of texts) doc.addPage(A4).drawText(text, { x: 72, y: 700, size: 12, font })
  const x = 72 + font.widthOfTextAtSize('Seite drei ', 12)
  const page3 = doc.getPage(2)
  const inline = new Uint8Array([...bytesOf(`q 20 0 0 10 ${x} 690 cm BI /W 1 /H 1 /CS /G /BPC 8 ID `), 0x80, ...bytesOf(' EI Q')])
  page3.node.addContentStream(stream(doc, inline))
  return { doc, areas: [rect(2, x - 1, 688, 22, 16)], canaries: { texts: [] }, unprotected: ['glyph', 'inline-image'], fallback: 'inline-image', cleaned: ['seven'] }
})
add('R32', 'FontDescriptor mit CharSet und CIDSet; Differences-Kodierung', async () => {
  const doc = await create()
  const simple = type1cFont(doc, { encoding: doc.context.obj({ Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [49, 'one', 55, 'seven', 65, 'A', 'B', 'C'] }), charSet: '/A/B/C/one/seven/space' })
  const areas = await minimalFontPages(doc, [{ key: 'C1', ref: simple }])
  const line = await notoLine(doc, 'Kennung 4172 Code', '4172', { y: 600, page: doc.getPage(0) })
  doc.getPage(1).drawText('Seite zwei 1 2 4', { x: 72, y: 600, size: 12, font: line.font })
  return { doc, areas: [...areas, line.area], canaries: { texts: [] }, unprotected: ['glyph'], cleaned: ['seven'], after: 'cidSet' }
})
add('R33', 'Formular-Standardschrift im DR und Anmerkungs-Erscheinung mit derselben Schrift', async () => {
  const doc = await create(), line = await notoLine(doc, 'Frist 9 Tage', '9')
  const form = doc.getForm(), field = form.createTextField('frist')
  // The field sits on page 2, so a raster page 1 leaves the shared font behind.
  field.setText('7 Tage'); field.addToPage(doc.addPage(A4), { x: 72, y: 500, width: 200, height: 24 }); field.updateAppearances(line.font)
  const acro = form.acroForm.dict
  if (!acro.has(PDFName.of('DR'))) acro.set(PDFName.of('DR'), doc.context.obj({ Font: {} }))
  const dr = acro.lookup(PDFName.of('DR'), PDFDict)
  if (!dr.has(PDFName.of('Font'))) dr.set(PDFName.of('Font'), doc.context.obj({}))
  dr.lookup(PDFName.of('Font'), PDFDict).set(PDFName.of('Noto'), line.font.ref)
  return { doc, areas: [line.area], canaries: { texts: [] }, unprotected: ['glyph'], cleaned: ['nine'], save: { updateFieldAppearances: false } }
})
add('R34', 'Beschädigte Schrift bzw. CFF2', async () => {
  const doc = await create()
  const broken = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Kaputt', Flags: 32, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80, FontFile2: stream(doc, bytesOf('kein TrueType, nur Bytes')) }))
  const brokenFont = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Kaputt', FirstChar: 32, LastChar: 126, Widths: new Array(95).fill(500), Encoding: 'WinAnsiEncoding', FontDescriptor: broken }))
  const cff2 = doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Variabel', Flags: 32, FontBBox: [0, 0, 1000, 1000], ItalicAngle: 0, Ascent: 800, Descent: -200, CapHeight: 700, StemV: 80, FontFile3: stream(doc, cff2OpenType(), { Subtype: 'OpenType' }) }))
  const cff2Font = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Variabel', FirstChar: 32, LastChar: 126, Widths: new Array(95).fill(500), Encoding: 'WinAnsiEncoding', FontDescriptor: cff2 }))
  rawPage(doc, 'BT /K 12 Tf 72 700 Td (Kaputte Schrift) Tj ET BT /V 12 Tf 72 650 Td (Variable Schrift) Tj ET', { Font: { K: brokenFont, V: cff2Font } })
  return { doc, areas: [rect(0, 70, 640, 200, 80)], canaries: { texts: [] }, unprotected: ['glyph', 'font'] }
})

add('R35', 'Einfache TrueType-Schrift (cmap, post, zusammengesetzte Glyphen) und OpenType-CFF: „7“ nur im Bereich', async () => {
  const doc = await create(), areas = await minimalFontPages(doc, [{ key: 'TT', ref: sfntSimpleFont(doc, 'TrueType') }, { key: 'OT', ref: sfntSimpleFont(doc, 'OpenType') }])
  return { doc, areas, canaries: { texts: [] }, unprotected: ['glyph'], cleaned: ['seven', 'sevenpart'] }
})

/** Cases that are not a PDF of their own; they are state-level tests of a later ticket. */
export const STATE_CASES = [
  { id: 'R28', title: 'Dokument ändert sich während des Trockenlaufs', ticket: 'T26.4', uses: 'R1', reason: 'Ein Zustandsfall (RedactionRun, SHA-256 + Run-ID), kein PDF. Nutzt R1.' },
]

async function postProcess(bytes, after) {
  if (!after) return bytes
  return reload(bytes, async doc => {
    const drop = {
      toUnicode: () => { for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(PDFName.of('Subtype'))?.toString() === '/Type0') o.delete(PDFName.of('ToUnicode')) },
      cidSet: () => {
        for (const [, o] of doc.context.enumerateIndirectObjects()) {
          if (!(o instanceof PDFDict) || o.get(PDFName.of('Type'))?.toString() !== '/FontDescriptor' || !o.has(PDFName.of('FontFile2'))) continue
          const font = decodePDFRawStream(o.lookup(PDFName.of('FontFile2'))).decode(), view = new DataView(font.buffer, font.byteOffset, font.byteLength)
          let glyphs = 0
          for (let t = 0; t < view.getUint16(4); t++) if (view.getUint32(12 + 16 * t) === 0x6d617870) glyphs = view.getUint16(view.getUint32(12 + 16 * t + 8) + 4)
          const bits = new Uint8Array(Math.ceil(glyphs / 8))
          for (let g = 0; g < glyphs; g++) bits[g >> 3] |= 0x80 >> (g & 7)
          o.set(PDFName.of('CIDSet'), doc.context.register(doc.context.flateStream(bits)))
        }
      },
    }
    drop[after]()
  })
}

/** All PDF cases, freshly generated. */
export async function redactionFixtures() {
  const out = []
  for (const c of cases) {
    const built = await c.build()
    const bytes = await postProcess(await finish(built.doc, built.save), built.after)
    out.push({ id: c.id, title: c.title, bytes, areas: built.areas, canaries: { texts: built.canaries.texts ?? [], codes: built.canaries.codes ?? [] }, unprotected: built.unprotected, fallback: built.fallback, cleaned: built.cleaned, additions: built.additions })
  }
  return out
}
