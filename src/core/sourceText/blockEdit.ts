/** Writing a changed paragraph (block) into the page and proving the result. */
import { msg } from '../../i18n'
import { analyze } from './analysis'
import type { Analysis } from './analysis'
import { glyphBoxes, layoutContext, layoutWithDonors, planPush } from './blockPlan'
import type { EditWay } from './blockPlan'
import type { Run } from './contentState'
import { supportedSourceText } from './encoding'
import { inkBox, placeLine } from './mixedBlocks'
import type { SourceBlock } from './mixedBlocks'
import { fail } from './refusal'
import { overlap } from './space'
import { tightenBlock } from './tighten'
import { expectedRun, verifyMoved, verifyResult } from './verifyEdit'
import type { ExpectedRun } from './verifyEdit'
import { addFontResources, emitAt, writeStreams } from './writeContent'

/** Re-lay out a reconstructed paragraph block: whole words move between its
 * lines, following fragments move with the text, and nothing outside the block
 * moves. The block stays top anchored; extra lines need proved free space.
 * Every member show is replaced by an invisible show of the same advance and
 * the text state is restored, so operators between members keep their effect.
 * With `way.push` the following paragraphs of the column are emitted again,
 * unchanged but `push` pt lower; the re-analysis must find each of them glyph
 * for glyph at its old x and its old baseline minus `push`. */
export async function previewBlock(result: Analysis, block: SourceBlock, replacement: string, pageIndex: number, way: EditWay = {}) {
  const { doc, page, runs, obstacles, refs } = result
  if (!supportedSourceText(replacement) || !replacement.trim())
    fail(msg('sourceText.edit.replacement'))
  if (replacement === block.text) fail(msg('sourceText.edit.paragraphUnchanged'))
  if (way.push !== undefined && !(way.push > 0 && way.push < 400)) fail(msg('sourceText.worker.badRequest'))
  const { layout, resources } = await layoutWithDonors(result, way.tighten ? tightenBlock(block, way.tighten) : block, replacement)
  if (!layout.ok)
    fail(
      layout.reason === 'char'
        ? msg('sourceText.edit.charAbsent', layout.char)
        : msg('sourceText.edit.wordWide'),
    )
  const moved = way.push ? planPush(result, block, way.push) : []
  const dy = way.push ?? 0
  const { glyphs, lines: placed } = layout
  const ctx = layoutContext(result, block, glyphs, moved.length ? { members: new Set(moved.flatMap((b) => b.members)), dy } : undefined)
  placed.forEach((line, i) => {
    const ink = inkBox(glyphs, line)
    if (!ink) return
    const old = ctx.oldSlots[i]
    const problem = ctx.blocked(old ? ctx.slot(line.left, line.baseline, Math.max(line.extent, ink.right)) : ink, old, ink)
    if (problem) fail(problem)
  })
  if (ctx.decorations.length) {
    const original = block.lines.map((l) => ({ ...l, ...placeLine(block.glyphs, l.from, l.to, l.left) }))
    const before = glyphBoxes(block.glyphs, original),
      after = glyphBoxes(glyphs, placed)
    const at = new Map(after.filter((a) => a.orig >= 0).map((a) => [a.orig, a]))
    for (const d of ctx.decorations) {
      const under = new Set<number>()
      for (const b of before) {
        if (!overlap(b.box, d)) continue
        under.add(b.orig)
        const a = at.get(b.orig)
        if (!a || Math.abs(a.x - b.x) > 0.01 || Math.abs(a.baseline - b.baseline) > 1e-6)
          fail(msg(d.keep ? 'sourceText.edit.redactionMoves' : 'sourceText.edit.pinnedMoves'))
      }
      if (after.some((a) => overlap(a.box, d) && !(a.orig >= 0 && under.has(a.orig))))
        fail(msg(d.keep ? 'sourceText.edit.intoRedaction' : 'sourceText.edit.intoDecoration'))
    }
  }
  const lowered = (b: SourceBlock) => b.lines.map((l) => ({ from: l.from, to: l.to, left: l.left, baseline: Number((l.baseline - dy).toFixed(6)), ...placeLine(b.glyphs, l.from, l.to, l.left) }))
  const parts = [{ block, out: emitAt(result, block, glyphs, placed) }, ...moved.map((b) => ({ block: b, out: emitAt(result, b, b.glyphs, lowered(b)) }))]
  const edits = new Map<Run['stream'], { start: number; end: number; text: string }[]>()
  for (const { out } of parts) for (const e of out.edits) edits.set(e.stream, [...(edits.get(e.stream) ?? []), e])
  const changes = [...edits].map(([stream, list]) => {
    let text = stream.text
    for (const e of list.sort((a, b) => b.start - a.start))
      text = text.slice(0, e.start) + e.text + text.slice(e.end)
    return { stream, text }
  })
  addFontResources(result, resources.filter((r) => glyphs.some((g) => g.fontRaw === r.raw)))
  writeStreams(doc, page, refs, changes)
  const bytes = await doc.save({ updateFieldAppearances: false }),
    checked = await analyze(bytes, pageIndex, result.bounds)
  const firsts = new Map(parts.map((p) => [p.block.members[0], p.out.expected])),
    members = new Set(parts.flatMap((p) => p.block.members))
  const expected: ExpectedRun[] = []
  runs.forEach((r, i) => {
    if (firsts.has(i)) expected.push(...firsts.get(i)!)
    else if (!members.has(i)) expected.push(expectedRun(r))
  })
  verifyResult(checked, expected, obstacles)
  for (const b of moved) verifyMoved(checked, b, dy)
  return bytes
}
