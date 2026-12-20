/** A change of one selected run: a paragraph goes to blockEdit.ts, a fragment is rewritten in place here.
 * Original operators, resources and tags are preserved; only the one text-show operand is replaced. */
import { MessageError, msg } from '../../i18n'
import { analyze } from './analysis'
import { previewBlock } from './blockEdit'
import type { EditWay } from './blockPlan'
import type { PageBounds } from './checkedBounds'
import { glyphs } from './contentState'
import { editable } from './eligibility'
import { supportedSourceText } from './encoding'
import { fail } from './refusal'
import type { Rect } from './sourceGeometry'
import type { SourceSelection } from './sourceTypes'
import { contains, overlap, separation } from './space'
import { expectedRun, verifyResult } from './verifyEdit'
import { showPrefix, writeStreams } from './writeContent'

export async function previewPageSource(
  input: Uint8Array,
  selection: SourceSelection,
  replacement: string,
  way: EditWay = {},
  pageBounds?: PageBounds,
) {
  selection = { ...selection }
  if (!selection.runId.startsWith('mixed:')) throw new MessageError(msg('sourceText.edit.badSelection'))
  const pageIndex = Number(selection.runId.split(':')[1]),
    result = await analyze(input, pageIndex, pageBounds),
    { doc, page, runs, obstacles, revision, refs } = result
  const run = runs.find((r) => r.view.id === selection.runId)
  if (
    selection.digest !== revision ||
    !run ||
    run.view.text !== selection.expectedText
  )
    fail(msg('sourceText.edit.stale'))
  if (selection.scope === 'paragraph') {
    const index = runs.indexOf(run),
      block = result.blocks.find((b) => b.members.includes(index))
    if (!block)
      fail(
        msg('sourceText.edit.noParagraph'),
      )
    return previewBlock(result, block, replacement, pageIndex, way)
  }
  if (way.tighten || way.push) fail(msg('sourceText.edit.wholeParagraphs'))
  if (!editable(run))
    fail(
      msg('sourceText.edit.notEditable'),
    )
  // Edge spaces of a fragment are ordinary text; only a blank result is refused.
  if (!supportedSourceText(replacement) || !replacement.trim())
    fail(msg('sourceText.edit.replacement'))
  const encoded = run.font.codec.encode(replacement)
  if (!encoded.ok)
    fail(
      msg('sourceText.edit.charMissing'),
    )
  const codes = encoded.value.hex
      .match(new RegExp(`.{${run.font.codeBytes * 2}}`, 'g'))!
      .map((v) => parseInt(v, 16)),
    chars = Array.from(replacement),
    old = Array.from(run.view.text),
    adjustments: number[] = []
  let prefix = 0,
    suffix = 0
  while (
    prefix < Math.min(chars.length, old.length) &&
    chars[prefix] === old[prefix]
  )
    prefix++
  while (
    suffix < Math.min(chars.length - prefix, old.length - prefix) &&
    chars[chars.length - 1 - suffix] === old[old.length - 1 - suffix]
  )
    suffix++
  // Preserve kerning only inside unchanged prefix/suffix pairs. Never copy a
  // numeric TJ correction onto a newly introduced glyph pair or squeeze to fit.
  // An offset before the first glyph belongs to no pair: it places the text.
  adjustments[0] = run.adjustments[0] ?? 0
  for (let i = 1; i < codes.length; i++) {
    if (i < prefix) adjustments[i] = run.adjustments[i] ?? 0
    else if (i > chars.length - suffix)
      adjustments[i] = run.adjustments[old.length - (chars.length - i)] ?? 0
  }
  const candidate = glyphs(run.font, codes, adjustments, run.state),
    bounds = candidate.bounds
  for (const limit of result.limits)
    if (!contains(limit, bounds)) fail(msg('sourceText.edit.pageEdge'))
  if (run.clip && !contains(run.clip, bounds))
    fail(msg('sourceText.edit.clip'))
  // Preserve existing tight typography; new ink may not enter another object's
  // bounds or reduce its existing separation (up to the 3 pt safety margin).
  for (const other of [
    ...runs.filter((r) => r !== run && r.view.text.trim()).map((r) => r.bounds),
    ...obstacles,
  ]) {
    if (!overlap(bounds, other, 3)) continue
    if ((other as Rect).keep && overlap(bounds, other)) fail(msg('sourceText.edit.intoRedaction'))
    const oldOverlap = overlap(run.bounds, other)
    if (oldOverlap) {
      if (!contains(run.bounds, bounds))
        fail(
          msg('sourceText.edit.overlapsAlready'),
        )
      continue
    }
    const gap = Math.min(3, separation(run.bounds, other))
    if (overlap(bounds, other, Math.max(0, gap - 0.001)))
      fail(
        msg('sourceText.edit.gap'),
      )
  }
  const hex = encoded.value.hex
  let operand = '['
  for (let i = 0; i < codes.length; i++) {
    if (adjustments[i]) operand += `${adjustments[i]} `
    operand += `<${hex.slice(i * run.font.codeBytes * 2, (i + 1) * run.font.codeBytes * 2)}> `
  }
  // Restore the original post-show text matrix. Independently positioned later
  // fragments and relative Td/Tj continuations must not drift as a side effect.
  const compensation =
    ((candidate.advance - run.advance) * 1000) / run.state.size / run.state.hz
  operand += `${Number(compensation.toFixed(9))}] TJ`
  const changed =
    run.stream.text.slice(0, run.token.start) +
    showPrefix(run) +
    operand +
    run.stream.text.slice(run.end)
  writeStreams(doc, page, refs, [{ stream: run.stream, text: changed }])
  const bytes = await doc.save({ updateFieldAppearances: false }),
    checked = await analyze(bytes, pageIndex, result.bounds)
  verifyResult(
    checked,
    runs.map((r) => (r === run ? { ...expectedRun(r), text: replacement } : expectedRun(r))),
    obstacles,
  )
  return bytes
}


