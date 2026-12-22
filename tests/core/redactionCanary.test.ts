// Codex review 15: a redacted word that is also a field or structure name is still searched everywhere else.
import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { finishRedaction } from '../../src/core/pdf/redactionPipeline'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { withoutDelimiters } from '../../src/core/redaction/canary'
import { withoutFormatWords } from '../../src/core/redaction/pdfVocabulary'
import { verifyRedaction } from '../../src/core/redaction/verify'

/** A page whose area holds nothing any more; a field is called like the redacted word. */
async function document(extra?: (doc: PDFDocument) => void) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
  page.drawText('Vertrag', { x: 72, y: 760, size: 12, font })
  const form = doc.getForm(), named = form.createTextField('Mieter')
  named.setText('ja'); named.addToPage(page, { x: 72, y: 300, width: 200, height: 24 })
  extra?.(doc)
  return doc.save()
}
const area = { pageIndex: 0, x: 60, y: 60, width: 300, height: 40, fill: 'black' as const }

async function finish(bytes: Uint8Array, canaries: string[]) {
  const pages = await inspectPages(bytes, 'fixture')
  const result = await finishRedaction({ removed: bytes, pages, rasters: [], areas: [area], canaries, vanish: [] })
  if (result.kind !== 'done') throw new Error(result.kind)
  // Words in field names and tooltips become a question to the person; the cross-check itself still finds them.
  const findings = result.hints ? (await verifyRedaction(result.hints.bytes, [area], { texts: canaries, structural: true })).findings : result.findings
  return findings.filter(finding => finding.kind === 'canary')
}

test('the field name alone is no finding: only that structural occurrence is left out', async () => {
  expect(await finish(await document(), ['Mieter'])).toEqual([])
})

test('the same word in another field\'s value is still found (it was not searched at all before)', async () => {
  const bytes = await document(doc => {
    const other = doc.getForm().createTextField('Bemerkung')
    other.setText('Mieter Erika'); other.addToPage(doc.getPage(0), { x: 72, y: 200, width: 200, height: 24 })
  })
  expect((await finish(bytes, ['Mieter'])).length).toBeGreaterThan(0)
})

test('the same word as a comment\'s author (/T of an annotation, not a field) is found too', async () => {
  const bytes = await document(doc => {
    const note = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [400, 700, 420, 720], T: PDFString.of('Mieter'), Contents: PDFString.of('ok') }))
    doc.getPage(0).node.addAnnot(note)
  })
  expect((await finish(bytes, ['Mieter'])).length).toBeGreaterThan(0)
})

test('a longer name that merely contains the word is not exempt; and without the flag nothing is exempt', async () => {
  const bytes = await document(doc => { const list = doc.getForm().createTextField('MieterListe'); list.addToPage(doc.getPage(0), { x: 72, y: 200, width: 200, height: 24 }) })
  expect((await finish(bytes, ['Mieter'])).length).toBeGreaterThan(0)
  const plain = await document()
  expect((await verifyRedaction(plain, [area], { texts: ['Mieter'] })).findings.some(f => f.kind === 'canary')).toBe(true)
})

test('a number that is no name keeps being searched as before (the known 780 case is unchanged)', async () => {
  const bytes = await document(doc => { doc.getForm().getTextField('Mieter').setText('780') })
  expect((await finish(bytes, ['780'])).length).toBeGreaterThan(0)
})

/** A page with only text, no field and no name equal to the word anywhere in its objects. */
async function plainDocument(extra?: (doc: PDFDocument) => void) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
  page.drawText('Vertrag', { x: 72, y: 760, size: 12, font })
  extra?.(doc)
  return doc.save({ useObjectStreams: false })
}

test('a word that is no name of the file is not blanked as a name inside a content stream (a tag /Mieter is still found)', async () => {
  const bytes = await plainDocument(doc => {
    const tag = doc.context.register(doc.context.stream('/Mieter BMC EMC'))
    doc.getPage(0).node.addContentStream(tag)
  })
  const findings = (await verifyRedaction(bytes, [area], { texts: ['Mieter'], structural: true })).findings
  expect(findings.some(f => f.kind === 'canary')).toBe(true)
})

test('a word that is no field name of the file is not blanked as /T in leftovers of the file (an old comment author is still found)', async () => {
  const saved = await plainDocument()
  const tail = new TextEncoder().encode('\n%alte Fassung /T (Mieter)\n')
  const bytes = new Uint8Array(saved.length + tail.length); bytes.set(saved); bytes.set(tail, saved.length)
  const findings = (await verifyRedaction(bytes, [area], { texts: ['Mieter'], structural: true })).findings
  expect(findings.some(f => f.kind === 'canary')).toBe(true)
})

// Council 5 (Codex 1): at 36de5bb a field name that looks like a name pdf-lib makes up was no structure; it is searched as before.
test('a field name that looks generated (Account-12345) is no exemption: the word is found as at 36de5bb', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  doc.getForm().createTextField('Account-12345').addToPage(page, { x: 72, y: 300, width: 200, height: 24 })
  expect((await finish(await doc.save(), ['Account-12345'])).length).toBeGreaterThan(0)
  const saved = await plainDocument(), tail = new TextEncoder().encode('\n%alte Fassung /FT /Tx /T (Account-12345)\n')
  const bytes = new Uint8Array(saved.length + tail.length); bytes.set(saved); bytes.set(tail, saved.length)
  expect((await verifyRedaction(bytes, [area], { texts: ['Account-12345'], structural: true })).findings.some(f => f.kind === 'canary')).toBe(true)
})

// Council 5 (Gemini 1): only keys and the /T of real form fields are structure. A redacted value that survives as a name
// (/V, /AS, an appearance state) does not exempt itself, and a name elsewhere does not blank other streams or leftovers.
/** Where the word is found: object numbers, or 'Datei' for the whole file (leftovers). */
const foundIn = async (bytes: Uint8Array, word: string) =>
  (await verifyRedaction(bytes, [area], { texts: [word], structural: true })).findings.flatMap(f => f.kind === 'canary' ? [f.object] : [])
const inObject = async (bytes: Uint8Array, word: string) => (await foundIn(bytes, word)).some(where => where !== 'Datei')
/** A key /Mieter that is plain structure of the file (a private dictionary of the catalog). */
const mieterKey = (doc: PDFDocument) => doc.catalog.set(PDFName.of('PieceInfo'), doc.context.obj({ Mieter: { Private: 1 } }))

test('a checked box whose state is the redacted word (/V /Positiv, /AS, the appearance key) is found', async () => {
  const bytes = await plainDocument(doc => {
    const look = doc.context.register(doc.context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }))
    const box = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Btn', T: PDFString.of('Befund'), V: 'Positiv', AS: 'Positiv', Rect: [72, 300, 82, 310], AP: { N: { Positiv: look, Off: look } } }))
    doc.getPage(0).node.addAnnot(box)
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [box] }))
  })
  expect(await inObject(bytes, 'Positiv')).toBe(true)
})

test('a value name is found even when the same word is a key elsewhere', async () => {
  const bytes = await plainDocument(doc => {
    mieterKey(doc)
    doc.catalog.set(PDFName.of('Kunde'), doc.context.obj({ V: 'Mieter' }))
  })
  expect(await inObject(bytes, 'Mieter')).toBe(true)
})

test('/T on the page tree (it has /Kids, but is no form field) is found', async () => {
  const bytes = await plainDocument(doc => { doc.catalog.Pages().set(PDFName.of('T'), PDFString.of('Mieter')) })
  expect(await inObject(bytes, 'Mieter')).toBe(true)
})

test('a key elsewhere does not blank the word in metadata, which is no content stream', async () => {
  const bytes = await plainDocument(doc => {
    mieterKey(doc)
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream('<x:a>/Mieter</x:a>', { Type: 'Metadata', Subtype: 'XML' })))
  })
  expect(await inObject(bytes, 'Mieter')).toBe(true)
})

test('a key elsewhere does not blank /T (Mieter) in leftovers: only a real field name does', async () => {
  const doc = await PDFDocument.create(); doc.addPage([595, 842]); mieterKey(doc)
  const saved = await doc.save(), tail = new TextEncoder().encode('\n%alte Fassung /T (Mieter)\n')
  const bytes = new Uint8Array(saved.length + tail.length); bytes.set(saved); bytes.set(tail, saved.length)
  expect(await foundIn(bytes, 'Mieter')).toEqual(['Datei'])
})

test('a resource name in a page\'s content stays structure when it is a key of the resources', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const look = doc.context.register(doc.context.flateStream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }))
  page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Mieter: look } }))
  page.node.addContentStream(doc.context.register(doc.context.flateStream('q /Mieter Do Q')))
  expect(await foundIn(await doc.save(), 'Mieter')).toEqual([])
})

// Council 5, follow-up: names under structural keys (/Type /Page, /Subtype /Text, /BaseFont, /Filter, /S) are structure like keys;
// a redacted English word must not hit every PDF. Under content keys (/V, /AS) and unknown keys a name stays a value.
test('a redacted "Page" or "Text" is no finding in an ordinary PDF (/Type /Page, /Subtype /Text), compressed or not', async () => {
  for (const useObjectStreams of [true, false]) {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
    page.drawText('Vertrag', { x: 72, y: 760, size: 12, font })
    const note = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [400, 700, 420, 720], Contents: PDFString.of('ok'), A: { S: 'GoTo', D: [page.ref, 'Fit'] } }))
    page.node.addAnnot(note)
    const bytes = await doc.save({ useObjectStreams })
    expect(await foundIn(bytes, 'Page')).toEqual([])
    expect(await foundIn(bytes, 'Text')).toEqual([])
    expect(await foundIn(bytes, 'Helvetica')).toEqual([])
  }
})

test('/AS /Positiv alone (no appearance key, no /V) is still found', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
  const box = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Btn', T: PDFString.of('Befund'), AS: 'Positiv', Rect: [72, 300, 82, 310] }))
  page.node.addAnnot(box)
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [box] }))
  expect(await inObject(await doc.save(), 'Positiv')).toBe(true)
})

// Kindergeldantrag and W-4: words read with a bracket, like „(zu“. In drawing instructions brackets also delimit strings.
describe('a redacted word with a bracket', () => {
  const content = (text: string) => document(doc => {
    const page = doc.getPage(0), F1 = page.node.newFontDictionary('F1', doc.embedStandardFont(StandardFonts.Helvetica).ref)
    page.node.addContentStream(doc.context.register(doc.context.flateStream(`BT ${F1} 12 Tf 72 500 Td ${text} ET`)))
  })
  test.each([
    ['(zu', '(zu Hause) Tj'],
    ['Partner)', '(mit Partner) Tj'],
    ['(If', '[(If ) -20 (you)] TJ'],
  ])('%s is not found in the notation %s', async (word, text) => {
    expect(await finish(await content(text), [word])).toEqual([])
  })
  test.each([
    ['(zu', '(\\(zu Hause\\)) Tj'],
    ['(zu', '(bis (zu Hause)) Tj'],
    ['Partner)', '(mit \\(Partner\\) hier) Tj'],
    ['(zu', '(\\050zu Hause) Tj'],
    ['(zu', '[(\\() 0 (zu Hause)] TJ'],
    ['(zu', '<287A7520> Tj'],
    ['(zu', '(ja) Tj % (zu Hause'],
  ])('counter-test: %s as text is found in %s', async (word, text) => {
    expect((await finish(await content(text), [word])).length).toBeGreaterThan(0)
  })
  test('counter-test: outside drawing instructions every bracket is text', async () => {
    const xmp = await document(doc => { doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.flateStream('<dc:title>Anna (zu Hause)</dc:title>', { Type: 'Metadata', Subtype: 'XML' }))) })
    expect((await verifyRedaction(xmp, [area], { texts: ['(zu'], structural: true })).findings).toContainEqual(expect.objectContaining({ kind: 'canary' }))
    const leftover = Uint8Array.from([...await document(), ...Buffer.from('\nAnna (Musterfrau) ')])
    expect((await verifyRedaction(leftover, [area], { texts: ['(Musterfrau'], structural: true })).findings).toContainEqual(expect.objectContaining({ kind: 'canary', object: 'Datei' }))
  })
  test('whatever a string shows keeps its brackets, also after stray brackets in picture data', () => {
    const text = fc.string({ unit: fc.constantFrom('(', ')', '\\', 'a', 'b', ' ', '%', '\n'), maxLength: 12 })
    fc.assert(fc.property(text, text, fc.string({ unit: fc.constantFrom('(', 'x', ' '), maxLength: 5 }), (before, after, stray) => {
      const escape = (s: string) => s.replace(/[()\\]/g, c => `\\${c}`)
      const drawn = withoutDelimiters(`${stray}(${escape(before)}\\(zu${escape(after)}) Tj (zu Hause) Tj`)
      expect(drawn).toContain('(zu' + escape(after))
      if (!stray.includes('(')) expect(drawn.split('(zu').length).toBe(2 + escape(before + after).split('(zu').length - 1)
    }))
  })
})

describe('words of the PDF language are no leftover', () => {
  // Found with real forms: „sources“ in /Resources (W-4), „get“ in /Widget (1040), „period“ in /periodcentered (I-9).
  const withFont = (doc: PDFDocument) => {
    const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def 1 begincodespacerange <00> <FF> endcodespacerange endcmap end end'
    doc.context.register(doc.context.obj({
      Type: 'Font', Subtype: 'TrueType', BaseFont: 'ABCDEF+TimesNewRomanPS-BoldMT', ToUnicode: doc.context.register(doc.context.flateStream(cmap)),
      Encoding: { Type: 'Encoding', Differences: [183, 'periodcentered'] },
      FontDescriptor: { Type: 'FontDescriptor', FontName: 'ABCDEF+TimesNewRomanPS-BoldMT', FontFamily: PDFString.of('Times New Roman'), FontStretch: 'Condensed' },
    }))
  }
  test.each(['sources', 'get', 'period', 'Roman', 'New', 'code', 'space', 'source', 'Adobe', 'end', 'stream', 'Contents', 'age'])('„%s“', async text => {
    const doc = await PDFDocument.load(await document()); withFont(doc)
    const found = (await verifyRedaction(await doc.save({ useObjectStreams: false }), [area], { texts: [text], structural: true })).findings
    expect(found.filter(f => f.kind === 'canary')).toEqual([])
  })
  const kept: [string, string, (doc: PDFDocument) => void][] = [
    ['a program\'s own key', 'sources', doc => { doc.getPage(0).node.set(PDFName.of('HumanResourcesFile'), doc.context.obj(1)) }],
    ['a value that is spelled like a key', 'get', doc => { doc.getForm().getTextField('Mieter').acroField.dict.set(PDFName.of('V'), PDFName.of('Widget')) }],
    ['a state of a box', 'get', doc => { doc.getPage(0).node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 9, 9], AP: { N: { Widget: doc.context.register(doc.context.flateStream('')) } } }))) }],
    ['a glyph name outside a font', 'period', doc => { doc.catalog.set(PDFName.of('Eigenes'), PDFName.of('periodcentered')) }],
    ['a glyph name of the program\'s own', 'Meier', doc => { doc.context.register(doc.context.obj({ Type: 'Encoding', Differences: [1, 'MeierLogo'] })) }],
    ['a font called after someone', 'Meier', doc => { doc.context.register(doc.context.obj({ Type: 'Font', BaseFont: 'ABCDEF+MeierSans-Bold' })) }],
    ['a string', 'sources', doc => { doc.catalog.set(PDFName.of('Eigenes'), PDFString.of('/Resources')) }],
    ['a word in a character map that is not its frame', 'source', doc => { doc.context.register(doc.context.obj({ Type: 'Font', ToUnicode: doc.context.register(doc.context.flateStream('% sources of Meier')) })) }],
    ['text drawn on a page', 'sources', doc => { const page = doc.getPage(0); page.node.addContentStream(doc.context.register(doc.context.flateStream('q (/Resources) pop Q'))) }],
    ['a tag that is an ordinary word', 'Design', doc => { doc.getPage(0).node.addContentStream(doc.context.register(doc.context.flateStream('/Design BMC EMC'))) }],
    ['a property that is an ordinary word', 'Design', doc => { doc.getPage(0).node.addContentStream(doc.context.register(doc.context.flateStream('/Akte <</Abteilung /Design>> BDC EMC'))) }],
    ...['% Identity Meier', '/Note (Adobe Meier) def', '/Note (Adobe (x) Meier) def', '/Note (Adobe) def'].map((map): [string, string, (doc: PDFDocument) => void] =>
      [`in a character map: ${map}`, map.includes('Meier') ? map.replace(/^\S+ \(?|\) def$/g, '') : 'Adobe', doc => { doc.context.register(doc.context.obj({ Type: 'Font', ToUnicode: doc.context.register(doc.context.flateStream(map)) })) }]),
    ['a collection\'s name elsewhere', 'Adobe', doc => { doc.catalog.set(PDFName.of('Eigenes'), doc.context.obj({ Ordering: PDFString.of('Adobe') })) }],
    ['a typeface\'s name elsewhere', 'Georgia', doc => { doc.catalog.set(PDFName.of('Eigenes'), doc.context.obj({ FontFamily: PDFString.of('Georgia') })) }],
    ['a tag of the program\'s own in the content', 'sources', doc => { const page = doc.getPage(0); page.node.addContentStream(doc.context.register(doc.context.flateStream('/MyResources BMC EMC'))) }],
  ]
  test.each(kept)('still found: %s', async (_, text, add) => {
    const doc = await PDFDocument.load(await document()); add(doc)
    const found = (await verifyRedaction(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }), [area], { texts: [text], structural: true })).findings
    expect(found.some(f => f.kind === 'canary')).toBe(true)
  })
  test('a crafted file does not stall the search', () => {
    const started = performance.now()
    withoutFormatWords('/Differences [ '.repeat(100_000))
    expect(performance.now() - started).toBeLessThan(2000)
  })
  test('still found: leftovers of an old version of the file', async () => {
    const bytes = await document(), old = new TextEncoder().encode('\n% 9 0 obj << /Personen (resources) >> endobj\n')
    const found = (await verifyRedaction(Uint8Array.from([...bytes, ...old]), [area], { texts: ['sources'], structural: true })).findings
    expect(found.some(f => f.kind === 'canary')).toBe(true)
  })
})
