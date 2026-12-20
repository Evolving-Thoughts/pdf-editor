// Comparison test for „Text ändern“: what analyze(), inspectPageSource() and the write ways
// (previewPageSource for paragraphs and fragments, with tighten and push, findGlyphSources)
// produce for a fixed set of PDFs, held as a snapshot. A structural rebuild of mixedPdf.ts
// must leave it unchanged. Checks run on canonical data, not on saved bytes or revisions,
// so PDFs that are generated anew (dates in the document) compare the same.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import fontkit from '@pdf-lib/fontkit'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, StandardFonts, decodePDFRawStream } from 'pdf-lib'
import { analyze, findGlyphSources, inspectPageSource, previewPageSource, type EditWay, type PageBounds } from '../../src/core/sourceText/mixedPdf'
import { MessageError } from '../../src/i18n'
import { twoSubsetsPdf } from '../../scripts/fixtures/two-subsets.mjs'

const n = PDFName.of
const lit = (t: string) => t.replace(/[\\()]/g, (c) => '\\' + c)

/** JSON without font objects, PDF objects and functions; Maps and Sets as arrays. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v instanceof Map) return [...v.entries()]
    if (v instanceof Set) return [...v]
    if (v instanceof Uint8Array) return Array.from(v)
    if (v instanceof PDFRef) return v.toString()
    if (v && typeof v === 'object' && 'codec' in v && 'decode' in v) return `font:${(v as { name: string }).name}`
    return v
  })
}
const digest = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex').slice(0, 24)

const refusal = (error: unknown) => {
  if (error instanceof MessageError) return { refused: canonical(error.msg) }
  if (error instanceof Error) return { error: `${error.name}: ${error.message}` }
  throw error
}

type Analysis = Awaited<ReturnType<typeof analyze>>
function analysisData(a: Analysis) {
  return {
    runs: a.runs.map((r) => ({
      view: r.view, bounds: r.bounds, clip: r.clip, font: r.font.name, state: { ...r.state, font: r.state.font?.name },
      stream: { ref: r.stream.ref.toString(), index: r.stream.index }, token: { start: r.token.start, end: r.token.end, kind: r.token.kind },
      end: r.end, advance: r.advance, adjustments: r.adjustments, codes: r.codes, fontRaw: r.fontRaw, fill: r.fill, bt: r.bt, mc: r.mc,
      tagged: r.tagged, paint: r.paint, locked: r.locked, actual: r.actual, span: r.span, mcid: r.mcid, op: r.op, quote: r.quote, scale: r.scale,
    })),
    obstacles: a.obstacles,
    refs: a.refs.map(String),
    blocks: a.blocks,
    inputs: a.inputs,
    limits: a.limits,
    bounds: a.bounds,
  }
}
async function analysisSummary(bytes: Uint8Array, page: number, bounds?: PageBounds) {
  try {
    const a = await analyze(bytes, page, bounds)
    return { runs: a.runs.length, blocks: a.blocks.map((b) => b.text.slice(0, 40)), obstacles: a.obstacles.length, data: digest(analysisData(a)) }
  } catch (error) {
    return refusal(error)
  }
}

/** Content of a page as written, decoded, with its font resource names. */
async function pageContent(bytes: Uint8Array, page: number) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), p = doc.getPage(page)
  const c = p.node.get(n('Contents')), v = doc.context.lookup(c)
  const refs = v instanceof PDFArray ? v.asArray() : [c]
  const streams = refs.map((r) => new TextDecoder('latin1').decode(decodePDFRawStream(doc.context.lookup(r) as PDFRawStream).decode()))
  const fonts = p.node.Resources()?.lookupMaybe(n('Font'), PDFDict)
  return { streams, fonts: fonts ? fonts.keys().map(String) : [], pages: doc.getPageCount() }
}
async function written(bytes: Uint8Array, page: number, bounds?: PageBounds) {
  const a = await analyze(bytes, page, bounds)
  return {
    blocks: a.blocks.map((b) => b.text),
    data: digest(analysisData(a)),
    content: digest(await pageContent(bytes, page)),
    inspect: digest(withoutDigest(await inspectPageSource(bytes, page, bounds))),
  }
}
const withoutDigest = (r: Awaited<ReturnType<typeof inspectPageSource>>) => ({ ...r, digest: undefined })

async function tryWrite(make: () => Promise<Uint8Array>, page: number, bounds?: PageBounds) {
  try {
    return await written(await make(), page, bounds)
  } catch (error) {
    return refusal(error)
  }
}

const sample = <T,>(list: readonly T[]) => [...new Set([list[0], list[Math.floor(list.length / 2)], list.at(-1)])].filter((x): x is T => x !== undefined)

/** Paragraph edits that reach the layout, the donor search, tighten and push. */
function paragraphEdits(text: string): [string, string, EditWay][] {
  const words = text.split(' ')
  const long = words.find((w) => w.length >= 3) ?? words[0]
  return [
    ['append', `${text} und noch einige Worte mehr dazu`, {}],
    ['shorten', words.length > 1 ? words.slice(0, -1).join(' ') : `${text}x`, {}],
    ['word', text.replace(long, 'Straße'), {}],
    ['tighten', `${text} ganz`, { tighten: 3 }],
    ['push', `${text} auf das Konto des Vermieters`, { push: 15 }],
    ['push more', `${text} auf das Konto des Vermieters`, { push: 30 }],
  ]
}

async function pageCase(bytes: Uint8Array, page: number, bounds?: PageBounds) {
  const out: Record<string, unknown> = { analysis: await analysisSummary(bytes, page, bounds) }
  let inspected: Awaited<ReturnType<typeof inspectPageSource>>
  try {
    inspected = await inspectPageSource(bytes, page, bounds)
  } catch (error) {
    out.inspect = refusal(error)
    return out
  }
  out.inspect = { runs: inspected.runs.length, blocks: inspected.blocks.length, data: digest(withoutDigest(inspected)) }
  const base = { digest: inspected.digest }
  for (const [i, block] of sample(inspected.blocks).entries()) {
    const selection = { ...base, runId: block.runId, expectedText: block.expectedText, scope: 'paragraph' as const }
    for (const [name, text, way] of paragraphEdits(block.text))
      out[`block ${i} ${name}`] = await tryWrite(() => previewPageSource(bytes, selection, text, way, bounds), page, bounds)
    try {
      out[`block ${i} glyphs`] = await findGlyphSources(bytes, selection, ['ß', '€', 'Ä', 'q'], bounds)
        .then((r) => ({ found: r.found, absent: r.absent, fonts: digest(r.fonts) }))
    } catch (error) {
      out[`block ${i} glyphs`] = refusal(error)
    }
  }
  const fragments = inspected.runs.filter((r) => r.text.trim())
  for (const [i, run] of sample(fragments).entries()) {
    const selection = { ...base, runId: run.id, expectedText: run.text }
    out[`fragment ${i} longer`] = await tryWrite(() => previewPageSource(bytes, selection, `${run.text}e`, {}, bounds), page, bounds)
    out[`fragment ${i} other`] = await tryWrite(() => previewPageSource(bytes, selection, run.text.replace(/\S/, 'W'), {}, bounds), page, bounds)
  }
  return out
}

async function documentCase(bytes: Uint8Array, bounds?: PageBounds) {
  let pages = 1
  try {
    pages = (await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })).getPageCount()
  } catch {
    // analyze() says why it cannot read the file
  }
  const out: Record<string, unknown> = {}
  for (let p = 0; p < Math.min(pages, 3); p++) out[`page ${p}`] = await pageCase(bytes, p, bounds)
  return out
}

/** One Helvetica page with what the analysis has to tell apart. */
async function column() {
  const d = await PDFDocument.create(), p = d.addPage([600, 800])
  const font = await d.embedFont(StandardFonts.Helvetica)
  p.node.set(n('Resources'), d.context.obj({
    Font: { F1: font.ref },
    ExtGState: { G1: d.context.obj({ Type: 'ExtGState', ca: 0.5 }), G2: d.context.obj({ Type: 'ExtGState', LW: 2 }) },
  }))
  const line = (t: string, x: number, y: number) => `BT /F1 12 Tf 1 0 0 1 ${x} ${y} Tm (${lit(t)}) Tj ET`
  const body = [
    'BT /F1 18 Tf 1 0 0 1 72 740 Tm (Eine Ueberschrift) Tj ET',
    line('Ein kurzer Absatz mit einigen Worten, der sich', 72, 700),
    line('ueber drei Zeilen erstreckt und danach endet,', 72, 685.6),
    line('damit Bearbeitungen umbrechen.', 72, 671.2),
    'BT /F1 12 Tf 1 0 0 1 72 640 Tm 0.2 Tc [(Gesperrt) -120 (er Text) 40 ( mit Kerning)] TJ ET',
    'BT /F1 12 Tf 14.4 TL 1 0 0 1 72 610 Tm (Zeile mit T-Stern) Tj (Fortsetzung) \' 2 0.1 (Und mit Anfuehrung) " ET',
    '0.9 g 70 560 300 30 re f 0 g',
    line('Text auf einem grauen Hintergrund liegt hier', 72, 575),
    line('und geht in der zweiten Zeile weiter.', 72, 560.6),
    '0 0 1 RG 72 528 m 160 528 l S',
    line('Unterstrichener Absatz mit einem Link darin.', 72, 530),
    'q 60 480 250 30 re W n',
    line('Geschnittener Text in einem Rechteck', 72, 495),
    'Q',
    'BT /F1 12 Tf 80 Tz 1 0 0 1 72 450 Tm (Schmal gesetzte Zeile) Tj ET',
    'BT /F1 12 Tf 0 1 -1 0 500 300 Tm (Gedreht) Tj ET',
    '/G1 gs',
    line('Halb durchsichtiger Absatz steht hier.', 72, 420),
    '/G2 gs',
    '/Span << /ActualText (fi) >> BDC BT /F1 12 Tf 1 0 0 1 72 390 Tm (X) Tj ET EMC',
    line('Ein Absatz unter der Ligatur, mit Worten.', 72, 375),
    line('Der folgende Absatz bleibt stehen und hat zwei', 72, 340),
    line('Zeilen, die beim Schieben nach unten gehen.', 72, 325.6),
    line('Ganz unten steht ein letzter Absatz.', 72, 300),
  ].join('\n')
  p.node.set(n('Contents'), d.context.register(d.context.flateStream(body)))
  p.node.set(n('Annots'), d.context.obj([d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [200, 526, 230, 542], Border: [0, 0, 0] }))]))
  return d.save()
}

/** Embedded subset (two-byte codes), drawn by pdf-lib with several lines. */
async function embedded() {
  const d = await PDFDocument.create()
  d.registerFontkit(fontkit)
  const font = await d.embedFont(readFileSync('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'), { subset: true })
  const p = d.addPage([595, 842])
  p.drawText('Grüße aus Würzburg. Ein Absatz mit\nUmlauten über zwei Zeilen hinweg.', { font, size: 11, x: 60, y: 760, lineHeight: 14 })
  p.drawText('Ein zweiter Absatz, der darunter steht\nund ebenfalls umbricht.', { font, size: 11, x: 60, y: 700, lineHeight: 14 })
  p.drawText('Rechts daneben.', { font, size: 11, x: 400, y: 760 })
  p.setCropBox(20, 20, 555, 800)
  return d.save()
}

/** Tagged page: one paragraph element over two marked lines, one element with Alt text. */
async function tagged() {
  const d = await PDFDocument.create(), p = d.addPage([600, 800])
  const font = await d.embedFont(StandardFonts.Helvetica)
  p.node.set(n('Resources'), d.context.obj({ Font: { F1: font.ref } }))
  p.node.set(n('Contents'), d.context.register(d.context.flateStream([
    '/P << /MCID 0 >> BDC BT /F1 12 Tf 1 0 0 1 72 700 Tm (Erste Zeile eines getaggten Absatzes) Tj ET EMC',
    '/P << /MCID 1 >> BDC BT /F1 12 Tf 1 0 0 1 72 685.6 Tm (und seine zweite Zeile.) Tj ET EMC',
    '/Figure << /MCID 2 >> BDC BT /F1 12 Tf 1 0 0 1 72 640 Tm (Text mit Ersatztext) Tj ET EMC',
    '/P << /MCID 3 >> BDC BT /F1 12 Tf 1 0 0 1 72 600 Tm (Ein freier Absatz am Ende.) Tj ET EMC',
  ].join('\n'))))
  const pg = p.ref
  const el = (k: number[], extra: Record<string, unknown> = {}) => d.context.register(d.context.obj({ Type: 'StructElem', S: 'P', Pg: pg, K: k, ...extra }))
  const root = d.context.register(d.context.obj({ Type: 'StructTreeRoot', K: [el([0, 1]), el([2], { Alt: d.context.obj('Bild') }), el([3])] }))
  d.catalog.set(n('StructTreeRoot'), root)
  p.node.set(n('StructParents'), d.context.obj(0))
  return d.save()
}

/** A paragraph with two paragraphs right below it in the same column, and a page number far below. */
async function contract() {
  const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica)
  const words = 'Die Miete beträgt achthundertsiebzig Euro monatlich zuzüglich Nebenkosten und ist im Voraus spätestens am dritten Werktag eines Monats zu zahlen'
  const lines: string[] = []
  let line = ''
  for (const w of words.split(' ')) {
    const next = line ? `${line} ${w}` : w
    if (font.widthOfTextAtSize(next, 12) > 230) { lines.push(line); line = w } else line = next
  }
  lines.push(line)
  const p = d.addPage([595, 842]), next = 700 - lines.length * 15 - 2
  p.drawText(lines.join('\n'), { x: 50, y: 700, size: 12, font, lineHeight: 15 })
  p.drawText('Paragraph four keeps its words.', { x: 50, y: next, size: 12, font })
  p.drawText('Paragraph five keeps its words too.', { x: 50, y: next - 20, size: 12, font })
  p.drawText('Seite 1', { x: 280, y: 40, size: 10, font })
  return d.save()
}

/** A signature value makes every content change invalid. */
async function signed() {
  const d = await PDFDocument.create(), p = d.addPage([600, 800])
  p.drawText('Unterschrieben', { x: 72, y: 700, size: 12 })
  const field = d.context.register(d.context.obj({ FT: 'Sig', T: d.context.obj('Sig1'), V: d.context.obj({}) }))
  d.catalog.set(n('AcroForm'), d.context.obj({ Fields: [field], SigFlags: 3 }))
  return d.save()
}

const generated: [string, () => Promise<Uint8Array>, PageBounds?][] = [
  ['column', column],
  ['column with frame and redaction', column, { frame: { left: 50, right: 560, bottom: 280, top: 780 }, keepOut: [{ left: 300, right: 420, bottom: 660, top: 690 }] }],
  ['embedded subset', embedded],
  ['two subsets', () => twoSubsetsPdf()],
  ['tagged', tagged],
  ['contract', contract],
  ['signed', signed],
]
for (const [name, make, bounds] of generated)
  test(`mixedPdf snapshot: ${name}`, { timeout: 60_000 }, async () => {
    expect(await documentCase(await make(), bounds)).toMatchSnapshot()
  })

// Fixtures on disk (scripts/make-fixtures.mjs, npm run fixtures:real), not in git: compared where present.
const dirs = ['tests/fixtures', 'tests/fixtures/real'].map((d) => resolve(d))
const files = dirs.filter(existsSync).flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.pdf')).map((f) => join(d, f)))
for (const file of ['zweiseitig.pdf', 'zwei-teilmengen.pdf', 'real/dod_character.pdf', 'real/fw9.pdf', 'real/kg1.pdf']) {
  const path = resolve('tests/fixtures', file)
  test.skipIf(!files.includes(path))(`mixedPdf snapshot: fixture ${file}`, { timeout: 60_000 }, async () => {
    expect(await documentCase(new Uint8Array(readFileSync(path)))).toMatchSnapshot()
  })
}
