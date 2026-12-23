// An area drawn or resized by hand takes what the preview shows under it: not the lines beside it, though their stated boxes
// reach into it, and nothing it was pulled away from.
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { createRedaction, resizeRedaction, type Redaction } from '../../src/core/redactions'
import { glyphCover, markArea, pageGlyphs, snapMarks } from '../../src/core/textCover'
import { nodeEnv, openView } from './redactionEnv'

const SIZE = { width: 300, height: 200 }, LINES = ['Obere Zeile mit gjpq', 'Hier steht Geheimag drin', 'Untere ÄÖ Zeile (AB)']
/** Three lines of 9 pt text; the font states an ascent and descent far beyond its letters where `tall`. */
async function sheet(pitch: number, tall: boolean) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([SIZE.width, SIZE.height])
  LINES.forEach((line, i) => page.drawText(line, { x: 20, y: 120 - i * pitch, size: 9, font }))
  await font.embed()
  if (tall) {
    const dict = doc.context.lookup(font.ref) as unknown as { set(key: PDFName, value: unknown): void }
    dict.set(PDFName.of('FontDescriptor'), doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Helvetica', Flags: 32, Ascent: 1040, Descent: -325, CapHeight: 718, ItalicAngle: 0, StemV: 88, FontBBox: [-166, -325, 1000, 1040] })))
  }
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
async function glyphsOf(bytes: Uint8Array) {
  const view = await openView(bytes)
  try { return pageGlyphs(await view.text(0), await view.size(0)) } finally { await view.destroy() }
}
const text = (glyphs: readonly { char?: string }[]) => glyphs.map(g => g.char).join('')
async function redact(bytes: Uint8Array, marks: Redaction[]) {
  const pages = await inspectPages(bytes, 'x'), result = await prepareRedaction(bytes, { overlays: [], pages, redactions: marks.map(m => ({ ...m, pageId: pages[0].id })) } as never, nodeEnv())
  expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
  return glyphsOf(new Uint8Array(result.source.bytes))
}
const unseen = (marks: readonly Redaction[], before: Awaited<ReturnType<typeof glyphsOf>>) => text(before.filter(g => marks.every(m => glyphCover(markArea(m, SIZE.height), g) === 'none')))

describe('an area by hand takes exactly what the preview shows under it', () => {
  for (const tall of [false, true]) for (const pitch of [10.3, 11, 12]) it(`drawn over a word (${tall ? 'tall' : 'plain'} font, lines ${pitch} pt apart)`, async () => {
    const bytes = await sheet(pitch, tall), before = await glyphsOf(bytes), word = before.filter(g => g.word === before.find(b => b.char === 'G')!.word), y = SIZE.height - (word[0].top + word[0].bottom) / 2
    const drawn = createRedaction('p', { x: word[1].left, y: y - 2 }, { x: word[6].right, y: y + 2 }, SIZE, 'black')!, marks = snapMarks(drawn, before, SIZE)
    const after = text(await redact(bytes, marks))
    expect(after).not.toContain('Geheimag')
    expect(after).toBe(unseen(marks, before))
  })
  it('pulled smaller, it gives back what it no longer lies on', async () => {
    const bytes = await sheet(14, false), before = await glyphsOf(bytes), drin = before.filter(g => g.word === before.find(b => b.char === 'G')!.word)
    const wide = createRedaction('p', { x: 18, y: 104 }, { x: 200, y: 114 }, SIZE, 'black')!, whole = text(await redact(bytes, [wide]))
    expect(whole).not.toContain('Hier')
    const small = resizeRedaction(wide, 'sw', drin[0].left - 0.5 - wide.x, 0, SIZE), after = text(await redact(bytes, [small]))
    expect(small.width).toBeLessThan(wide.width)
    expect(after).toContain('Hiersteht')
    expect(after).not.toContain('Geheimag')
    expect(after).toBe(unseen([small], before))
  })
  it('takes the letters of the next line as soon as it lies on them', async () => {
    const bytes = await sheet(11, true), before = await glyphsOf(bytes), low = before.find(g => g.char === 'U')!
    const drawn = createRedaction('p', { x: 18, y: SIZE.height - low.top - 3 }, { x: 60, y: 118 }, SIZE, 'black')!, after = text(await redact(bytes, [drawn]))
    expect(after).not.toContain('Untere')
    expect(after).not.toContain('Hier')
    expect(after).toContain('ObereZeile')
  })
})
