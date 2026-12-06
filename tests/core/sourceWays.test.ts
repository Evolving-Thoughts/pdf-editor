import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { expect, test } from 'vitest'
import { inspectPageSource, previewPageSource } from '../../src/core/sourceText/mixedPdf'
import type { EditWay } from '../../src/core/sourceText/mixedPdf'

const LEAD = 15
const words = 'Die Miete beträgt achthundertsiebzig Euro monatlich zuzüglich Nebenkosten und ist im Voraus spätestens am dritten Werktag eines Monats zu zahlen'
/** § 3 (four lines), § 4 and § 5 right below it, a page number far below. */
async function contract(options: { gap?: number; rule?: boolean; top?: number; footer?: boolean } = {}) {
  const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica)
  const lines: string[] = []
  let line = ''
  for (const w of words.split(' ')) { const next = line ? `${line} ${w}` : w; if (font.widthOfTextAtSize(next, 12) > 230) { lines.push(line); line = w } else line = next }
  lines.push(line)
  const p = d.addPage([595, 842]), gap = options.gap ?? 2, top = options.top ?? 700
  p.drawText(lines.join('\n'), { x: 50, y: top, size: 12, font, lineHeight: LEAD })
  const next = top - lines.length * LEAD - gap
  p.drawText('Paragraph four keeps its words.', { x: 50, y: next, size: 12, font })
  p.drawText('Paragraph five keeps its words too.', { x: 50, y: next - 20, size: 12, font })
  if (options.rule) p.drawLine({ start: { x: 50, y: next - 8 }, end: { x: 280, y: next - 8 }, thickness: 0.5, color: rgb(0, 0, 0) })
  if (options.footer !== false) p.drawText('Seite 1', { x: 280, y: 40, size: 10, font })
  return { bytes: await d.save(), lines }
}
/** The smallest push (one line, then in half points) the worker accepts. */
async function pushed(bytes: Uint8Array, text: (old: string) => string) {
  let last: unknown
  for (let extra = 0; extra <= LEAD; extra += 0.5) {
    try { return await change(bytes, text, { push: LEAD + extra }) } catch (error) { last = error }
  }
  throw last
}
async function change(bytes: Uint8Array, text: (old: string) => string, way?: EditWay) {
  const a = await inspectPageSource(bytes, 0)
  const run = a.runs.find(r => r.paragraph?.text.startsWith('Die Miete'))!
  return previewPageSource(bytes, { digest: a.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, text(run.paragraph!.text), way)
}
const at = (runs: Awaited<ReturnType<typeof runsOf>>, start: string) => runs.find(r => r.text.startsWith(start))!
const runsOf = async (bytes: Uint8Array) => (await inspectPageSource(bytes, 0)).runs
const longer = (t: string) => t.replace(' zu zahlen', ' auf das Konto des Vermieters zu zahlen')

test('without a way, a paragraph that needs another line is refused when the next paragraph is right below', async () => {
  const { bytes } = await contract()
  await expect(change(bytes, longer)).rejects.toThrow(/nicht genug freier Platz|Abstand|überlappen/)
})

test('pushing moves the following paragraphs down together, glyph for glyph, and leaves the page number', async () => {
  const { bytes } = await contract()
  const before = await runsOf(bytes)
  const out = await pushed(bytes, longer)
  const after = await runsOf(out), shift = at(before, 'Paragraph four').baseline - at(after, 'Paragraph four').baseline
  for (const start of ['Paragraph four', 'Paragraph five']) {
    expect(at(after, start).x).toBeCloseTo(at(before, start).x, 4)
    expect(at(after, start).baseline).toBeCloseTo(at(before, start).baseline - shift, 4)
    expect(at(after, start).text).toBe(at(before, start).text)
  }
  expect(at(after, 'Seite 1').baseline).toBe(at(before, 'Seite 1').baseline)
  const edited = (await inspectPageSource(out, 0)).runs.find(r => r.paragraph?.text.startsWith('Die Miete'))!
  expect(edited.paragraph!.text).toContain('Konto des Vermieters')
})

test('pushing is refused when a line between the paragraphs cannot move', async () => {
  const { bytes } = await contract({ rule: true })
  await expect(pushed(bytes, longer)).rejects.toThrow(/nicht mitrücken/)
})

test('pushing is refused when the page has no room at the bottom', async () => {
  const { bytes } = await contract({ top: 92, footer: false })
  await expect(pushed(bytes, longer)).rejects.toThrow(/nicht genug Platz/)
})

test('tighter spacing fits a slightly longer text without moving anything else', async () => {
  const { bytes } = await contract()
  const before = await runsOf(bytes)
  let text = (t: string) => t
  let refused = false
  for (let i = 1; i < 40 && !refused; i++) {
    const n = i
    text = (t: string) => t.replace(' zu zahlen', `${' bis'.repeat(n)} zu zahlen`)
    refused = await change(bytes, text).then(() => false, () => true)
  }
  expect(refused).toBe(true)
  let out: Uint8Array | undefined
  for (let p = 1; p <= 5 && !out; p++) out = await change(bytes, text, { tighten: p }).catch(() => undefined)
  expect(out).toBeDefined()
  const after = await runsOf(out!)
  const four = (runs: typeof before) => runs.find(r => r.text.startsWith('Paragraph four'))!
  expect(four(after).baseline).toBe(four(before).baseline)
  const count = async (b: Uint8Array) => (await inspectPageSource(b, 0)).blocks.find(x => x.text.startsWith('Die Miete'))!.lines.length
  expect(await count(out!)).toBe(await count(bytes))
})
