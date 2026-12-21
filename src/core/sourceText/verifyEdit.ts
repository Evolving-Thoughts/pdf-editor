/** Checking an edit: the written PDF, analysed again, must show every run as expected and every graphic unchanged. */
import { msg } from '../../i18n'
import type { Analysis } from './analysis'
import { placeLine } from './mixedBlocks'
import type { SourceBlock } from './mixedBlocks'
import { fail } from './refusal'

export interface ExpectedRun { text: string; fontName: string; fontRaw: string; fill: string; x: number; baseline: number; advance?: number; lead?: number }

/** What a run untouched by an edit must still look like afterwards. */
export const expectedRun = (r: Analysis['runs'][number]): ExpectedRun => ({
  text: r.view.text, fontName: r.view.fontName, fontRaw: r.fontRaw, fill: r.fill, x: r.view.x, baseline: r.view.baseline, advance: r.advance, lead: r.adjustments[0] ?? 0,
})

/** Every edit ends here: the written PDF is analyzed again and has to match, text by text. */
export function verifyResult(checked: Analysis, expected: readonly ExpectedRun[], obstacles: Analysis['obstacles']) {
  if (checked.runs.length !== expected.length)
    fail(msg('sourceText.edit.verifyCount'))
  checked.runs.forEach((after, i) => {
    const e = expected[i]
    if (
      after.view.text !== e.text ||
      after.view.fontName !== e.fontName ||
      after.fontRaw !== e.fontRaw ||
      after.fill !== e.fill ||
      Math.abs(after.view.x - e.x) > 1e-4 ||
      Math.abs(after.view.baseline - e.baseline) > 1e-4 ||
      (e.advance !== undefined && Math.abs(after.advance - e.advance) > 1e-5) ||
      (e.lead !== undefined && Math.abs((after.adjustments[0] ?? 0) - e.lead) > 1e-5)
    )
      fail(msg('sourceText.edit.verifyText'))
  })
  // Images, graphics and annotations are untouched by construction; prove it.
  if (
    checked.obstacles.length !== obstacles.length ||
    checked.obstacles.some((o, i) => (['left', 'right', 'bottom', 'top'] as const).some((k) => Math.abs(o[k] - obstacles[i][k]) > 1e-6))
  )
    fail(msg('sourceText.edit.verifyGraphics'))
}
/** A moved paragraph must look exactly as before, only `dy` lower. */
export function verifyMoved(checked: Analysis, b: SourceBlock, dy: number) {
  const top = b.lines[0]
  const found = checked.blocks.filter((c) => c.text === b.text && Math.abs(c.lines[0].left - top.left) < 1e-3 && Math.abs(c.lines[0].baseline - (top.baseline - dy)) < 1e-3)
  const same = found.length === 1 && found[0].lines.length === b.lines.length && b.lines.every((l, i) => {
    const c = found[0].lines[i]
    if (c.to - c.from !== l.to - l.from || Math.abs(c.left - l.left) > 1e-3 || Math.abs(c.baseline - (l.baseline - dy)) > 1e-3) return false
    const before = placeLine(b.glyphs, l.from, l.to, l.left).positions, after = placeLine(found[0].glyphs, c.from, c.to, c.left).positions
    return before.every((x, k) => Math.abs(x - after[k]) <= 0.01)
  })
  if (!same) fail(msg('sourceText.edit.verifyMoved'))
}
