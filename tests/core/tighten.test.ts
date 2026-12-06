import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, test } from 'vitest'
import { liveBlock, liveFont } from '../../src/core/sourceText/editModel'
import { inlineLayout, modelLimits } from '../../src/core/sourceText/inlineLayout'
import { placeLine } from '../../src/core/sourceText/mixedBlocks'
import { inspectPageSource } from '../../src/core/sourceText/mixedPdf'
import { TIGHTEN_MAX, tightenBlock, tighteningFor } from '../../src/core/sourceText/tighten'

const words = 'Die Miete beträgt achthundertsiebzig Euro monatlich zuzüglich Nebenkosten und ist im Voraus spätestens am dritten Werktag eines Monats zu zahlen'
/** A three-line paragraph with the next paragraph right below it: no free line. */
async function crowded() {
  const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica)
  const measure = (t: string) => font.widthOfTextAtSize(t, 12)
  const lines: string[] = []
  let line = ''
  for (const w of words.split(' ')) { const next = line ? `${line} ${w}` : w; if (measure(next) > 230) { lines.push(line); line = w } else line = next }
  lines.push(line)
  const p = d.addPage([595, 842])
  p.drawText(lines.join('\n'), { x: 50, y: 700, size: 12, font, lineHeight: 15 })
  p.drawText('Der folgende Absatz bleibt stehen.', { x: 50, y: 700 - lines.length * 15 - 2, size: 12, font })
  const analysis = await inspectPageSource(await d.save(), 0), fonts = analysis.fonts.map(liveFont)
  const model = analysis.blocks.find(b => b.text.startsWith('Die Miete'))!
  return { model, block: liveBlock(model, fonts), limits: modelLimits(model, analysis.rects) }
}
const width = (block: ReturnType<typeof liveBlock>, line = 0) => {
  const l = block.lines[line]
  return placeLine(block.glyphs, l.from, l.to, l.left).extent - l.left
}

test('three percent tighter makes the lines about three percent narrower', async () => {
  const { block } = await crowded()
  const ratio = width(tightenBlock(block, 3)) / width(block)
  expect(ratio).toBeGreaterThan(0.965)
  expect(ratio).toBeLessThan(0.975)
})

test('never tighter than the limit, and zero changes nothing', async () => {
  const { block } = await crowded()
  expect(tightenBlock(block, 0)).toBe(block)
  expect(width(tightenBlock(block, 40))).toBeCloseTo(width(tightenBlock(block, TIGHTEN_MAX)), 6)
  expect(TIGHTEN_MAX).toBe(5)
})

test('a text one word too long fits with the smallest step that is enough', async () => {
  const { model, block, limits } = await crowded()
  let text = model.text, view = inlineLayout(block, text, limits)
  for (let i = 0; i < 40 && view?.status.kind !== 'overflow'; i++) {
    text = text.replace(' zu zahlen', ' bis zu zahlen')
    view = inlineLayout(block, text, limits)
  }
  expect(view?.status.kind).toBe('overflow')
  const percent = tighteningFor(block, text, limits)
  expect(percent).not.toBeNull()
  expect(percent!).toBeGreaterThanOrEqual(1)
  expect(percent!).toBeLessThanOrEqual(TIGHTEN_MAX)
  expect(inlineLayout(tightenBlock(block, percent!), text, limits)?.status.kind).toBe('ok')
  if (percent! > 1) expect(inlineLayout(tightenBlock(block, percent! - 1), text, limits)?.status.kind).not.toBe('ok')
})

test('far too much text: tightening does not help and says so', async () => {
  const { model, block, limits } = await crowded()
  expect(tighteningFor(block, `${model.text} ${model.text}`, limits)).toBeNull()
})
