// Fonts that write their characters one below the other (Identity-V, Japanese and Chinese files): the word goes, the page keeps
// its text, and every other character stays where it was. Remover and cross-check read the metrics each on their own.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import fontkit from '@pdf-lib/fontkit'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { removeUnderAreas } from '../../src/core/redaction/remove'
import { verifyRedaction } from '../../src/core/redaction/verify'
import { searchDocument } from '../../src/core/search'
import { pageGlyphs } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { pageContent } from './redactionRemoveContentHelpers'
import { nodeEnv, openView } from './redactionEnv'

type Metrics = { DW2?: number[]; W2?: unknown[] }
/** `content`: `<text>` stands for the hex codes of that text. */
async function page(content: string, metrics: Metrics = {}) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(readFileSync('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'), { subset: false }), sheet = doc.addPage([300, 400])
  const coded = content.replace(/<([^>]*)>/g, (_, text: string) => font.encodeText(text).toString())
  await doc.flush()
  const dict = doc.context.lookup(font.ref, PDFDict)
  dict.set(PDFName.of('Encoding'), PDFName.of('Identity-V'))
  const kid = (dict.lookup(PDFName.of('DescendantFonts')) as unknown as { lookup(n: number, type: typeof PDFDict): PDFDict }).lookup(0, PDFDict)
  for (const [key, value] of Object.entries(metrics)) kid.set(PDFName.of(key), doc.context.obj(value as never))
  sheet.node.setFontDictionary(PDFName.of('F'), font.ref)
  sheet.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(coded)))
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
async function picture(bytes: Uint8Array) {
  const view = await openView(bytes, 144), image = await loadImage(Buffer.from((await view.rasterize(0, [])).png)), canvas = createCanvas(image.width, image.height), context = canvas.getContext('2d')
  await view.destroy(); context.drawImage(image, 0, 0)
  return context.getImageData(0, 0, image.width, image.height)
}
async function redact(bytes: Uint8Array, query: string) {
  const pages = await inspectPages(bytes, 'original'), view = await openView(bytes), size = await view.size(0), read = await view.text(0)
  await view.destroy()
  const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments: read }], query).map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs: pageGlyphs(read, size) })), 'white')
  expect(marks.length).toBeGreaterThan(0)
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks } as never, nodeEnv(144)), out = new Uint8Array(result.source.bytes)
  const after = await openView(out), text = (await after.text(0)).map(fragment => fragment.text).join('').replace(/\s+/g, ' ').trim()
  await after.destroy()
  return { plan: result.plans[0].kind, out, text, marks }
}

const COLUMN = 'BT /F 12 Tf 150 350 Td <KONTO MEIER ENDE> Tj ET'
describe('a word in a column', () => {
  it.each<[string, string, Metrics?]>([
    ['as usual', COLUMN],
    ['set wide by the font', COLUMN, { DW2: [880, -1500] }],
    ['with metrics per character', COLUMN, { W2: [0, 3000, -1200, 300, 700] }],
    ['with metrics in a list', COLUMN, { W2: [36, Array.from({ length: 180 }, (_, n) => [-1100, 400, 880][n % 3])] }],
    ['spaced and scaled', 'BT /F 12 Tf -0.8 Tc -1 Tw 60 Tz 3 Ts 150 350 Td <KONTO MEIER ENDE> Tj ET'],
    ['with numbers between the characters', 'BT /F 12 Tf 150 350 Td [<KON> 60 <TO MEI> 70 <ER> 50 < ENDE>] TJ ET'],
    ['with text after it in the same line', 'BT /F 12 Tf 80 Tz 150 350 Td <KONTO > Tj <MEIER> Tj < ENDE> Tj ET'],
    ['in turned text', 'BT /F 12 Tf 0 1 -1 0 50 200 Tm <KONTO MEIER ENDE> Tj ET'],
    ['beside other columns', 'BT /F 12 Tf 150 350 Td <KONTO MEIER ENDE> Tj 13 0 Td <ABCDEFGHIJKLMNOP> Tj -26 0 Td <QRSTUVWXYZABCDEF> Tj ET'],
  ])('goes alone, %s', async (_, content, metrics) => {
    const bytes = await page(content, metrics), { plan, out, text, marks } = await redact(bytes, 'MEIER')
    expect(plan).toBe('precise')
    expect(text.replace(/ /g, '')).toBe(content.includes('ABCDEF') ? 'KONTOENDEABCDEFGHIJKLMNOPQRSTUVWXYZABCDEF' : 'KONTOENDE')
    // Outside the bar not a pixel changes, inside nothing is left.
    const before = await picture(bytes), after = await picture(out), [bar] = marks, k = 2
    let moved = 0, dark = 0
    for (let y = 0; y < before.height; y++) for (let x = 0; x < before.width; x++) {
      const at = (y * before.width + x) * 4, inside = x >= bar.x * k - 3 && x <= (bar.x + bar.width) * k + 3 && y >= 800 - (bar.y + bar.height) * k - 3 && y <= 800 - bar.y * k + 3
      if (!inside && Math.abs(before.data[at] - after.data[at]) > 60) moved++
      if (inside && x > bar.x * k + 2 && x < (bar.x + bar.width) * k - 2 && y > 800 - (bar.y + bar.height) * k + 2 && y < 800 - bar.y * k - 2 && after.data[at] < 128) dark++
    }
    expect({ moved, dark }).toEqual({ moved: 0, dark: 0 })
  }, 20_000)
})

describe('the cross-check reads the column itself', () => {
  const found = async (...args: Parameters<typeof verifyRedaction>) => (await verifyRedaction(...args)).findings.map(f => f.kind).filter(kind => kind !== 'font')
  const area = (y: number, x = 144) => [{ pageIndex: 0, x, y, width: 12, height: 10, fill: 'black' as const }]
  it('finds a character left under an area', async () => {
    const bytes = await page(COLUMN)
    expect(await found(bytes, area(339), { texts: [] })).toContain('glyph')
    expect(await found(bytes, area(339, 160), { texts: [] })).toEqual([])
    expect(await found(bytes, area(100), { texts: [] })).toEqual([])
  })
  it('finds the space a word left behind at the end of its line', async () => {
    const bytes = await page('BT /F 12 Tf 150 350 Td [<KONTO > 5000] TJ ET')
    expect(await found(bytes, area(240), { texts: [] })).toContain('width-residue')
  })
  it.each<[string, Metrics]>([['a half entry', { W2: [1, 5, -1000] }], ['an entry given twice', { W2: [1, 50, -1000, 500, 880, 40, 60, -500, 500, 880] }], ['a broken default', { DW2: [880] }]])('refuses metrics it cannot rely on: %s', async (_, metrics) => {
    expect(await found(await page(COLUMN, metrics), area(100), { texts: [] })).toContain('unreadable')
  })
})

describe('columns and lines in one text object', () => {
  /** Where the picture differs, in points, outside the area. */
  const moved = async (one: Uint8Array, two: Uint8Array, area: { x: number; y: number; width: number; height: number }) => {
    const [a, b] = await Promise.all([picture(one), picture(two)])
    let count = 0
    for (let at = 0; at < a.data.length; at += 4) { const x = at / 4 % a.width / 2, y = 400 - Math.floor(at / 4 / a.width) / 2; if (Math.abs(a.data[at] - b.data[at]) > 40 && (x < area.x - 14 || x > area.x + area.width + 14 || y < area.y - 14 || y > area.y + area.height + 14)) count++ }
    return count
  }
  it.each([
    ['column first', 'BT /F 12 Tf 100 300 Td <OAB> Tj /H 12 Tf (SECRETS) Tj (    KEPT) Tj ET', { x: 90, y: 261, width: 62, height: 50 }],
    ['line first', 'BT /H 12 Tf 60 300 Td (ID SEC) Tj /F 12 Tf <ABCDEFGH> Tj /H 12 Tf (KEPT) Tj ET', { x: 76, y: 206, width: 36, height: 106 }],
  ])('what follows both stays in its place (%s)', async (_, content, area) => {
    const doc = await PDFDocument.load(await page(content)), sheet = doc.getPage(0)
    sheet.node.setFontDictionary(PDFName.of('H'), (await doc.embedFont('Helvetica')).ref)
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), { bytes: out, plans } = await removeUnderAreas(bytes, [{ pageIndex: 0, fill: 'white', ...area }], { paintBars: false })
    expect(plans[0]).toMatchObject({ kind: 'precise' })
    expect(await moved(bytes, out, area)).toBe(0)
  })
  it.each(['BT /F 12 Tf 100 300 Td <AB> Tj /H 12 Tf (SECRETS) Tj ET', 'BT /H 12 Tf 100 280 Td (SECRETS) Tj /F 12 Tf <AB> Tj ET'])('where nothing follows, nothing is written that tells how far they reached: %s', async content => {
    const doc = await PDFDocument.load(await page(content)), sheet = doc.getPage(0)
    sheet.node.setFontDictionary(PDFName.of('H'), (await doc.embedFont('Helvetica')).ref)
    const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), { bytes: out } = await removeUnderAreas(bytes, [{ pageIndex: 0, fill: 'white', x: 80, y: 240, width: 120, height: 80 }], { paintBars: false })
    expect((await pageContent(out)).text).not.toMatch(/TJ|Tj/)
  })
})

it('a font that only moves the place of the next text moves it down: the bar lies on the word', async () => {
  for (const more of ['', ' /Missing Do']) {
    const doc = await PDFDocument.load(await page(`BT /F 12 Tf 100 300 Td [2000] TJ /H 12 Tf (Meier) Tj ( geht) Tj ET${more}`))
    doc.getPage(0).node.setFontDictionary(PDFName.of('H'), (await doc.embedFont('Helvetica')).ref)
    const { marks, plan } = await redact(new Uint8Array(await doc.save({ useObjectStreams: false })), 'Meier')
    expect(plan).toBe(more ? 'raster' : 'precise')
    // 2000 / 1000 of 12 points below 300.
    expect(marks).toHaveLength(1)
    expect(marks[0].x).toBeGreaterThan(95)
    expect(marks[0].y + marks[0].height / 2).toBeGreaterThan(274)
    expect(marks[0].y + marks[0].height / 2).toBeLessThan(286)
  }
})
