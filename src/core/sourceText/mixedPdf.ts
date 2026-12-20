/** Page-scoped content adapter. Original operators/resources/tags are preserved;
 * only one supported text-show operand is replaced. Unknown painting fails the
 * selected page, never an unrelated page. This is not a general PDF interpreter. */
import { fail } from './refusal'
import { MessageError, msg } from '../../i18n'
import type { SourceRun, SourceSelection } from './sourceTypes'
import { supportedSourceText } from './encoding'
import { contains, overlap, separation } from './space'
import type { PageRect } from '../rects'
import type { Rect } from './sourceGeometry'
import { glyphs } from './contentState'
import type { Run } from './contentState'
import { editable, offeredBlocks } from './eligibility'
export { textString } from './contentState'
import { analyze } from './analysis'
import type { Analysis } from './analysis'
import { blockFonts, blockSpace, glyphBoxes, layoutContext, layoutWithDonors, planPush } from './blockPlan'
import type { EditWay } from './blockPlan'
export type { EditWay } from './blockPlan'
import { expectedRun, verifyMoved, verifyResult } from './verifyEdit'
import type { ExpectedRun } from './verifyEdit'
import { addFontResources, emitAt, showPrefix, writeStreams } from './writeContent'
import type { PageBounds } from './checkedBounds'
export type { PageBounds } from './checkedBounds'
export { MAX_KEEP_OUT } from './checkedBounds'
import { inkBox, placeLine } from './mixedBlocks'
import type { SourceBlock } from './mixedBlocks'
import { donorFont, editModels } from './editModel'
import type { EditFont } from './editModel'
import { tightenBlock } from './tighten'
import { findDonors } from './sameFont'
import type { Donor } from './sameFont'

export { fail }
export { analyze } from './analysis'
export async function inspectPageSource(bytes: Uint8Array, pageIndex: number, bounds?: PageBounds) {
  const result: Analysis = await analyze(bytes, pageIndex, bounds)
  // A block is offered only as a whole; one unsafe member keeps it fragment-only.
  const { views, offered } = offeredBlocks(result),
    member = new Map<number, SourceBlock>()
  for (const block of offered) for (const i of block.members) member.set(i, block)
  // One shared object per block: structured clone sends shared objects once,
  // not once per member run (HTML renderers emit one run per character).
  const paragraphs = new Map<SourceBlock, NonNullable<SourceRun['paragraph']>>()
  const paragraphOf = (block: SourceBlock) => {
    let p = paragraphs.get(block)
    if (!p)
      paragraphs.set(block, (p = {
        text: block.text,
        lineCount: block.lines.length,
      }))
    return p
  }
  const runs: SourceRun[] = []
  result.runs.forEach((r, i) => {
    const block = member.get(i)
    if (!block && !editable(r)) return
    const characters = views[i]
    runs.push({
      ...r.view,
      selection: characters ? { characters, groupId: block?.id } : undefined,
      paragraph: block ? paragraphOf(block) : undefined,
    })
  })
  if (!runs.length)
    fail(msg('sourceText.pdf.noText', pageIndex + 1))
  // Page content once for all blocks; each block lists its own rectangles.
  const rectOf = new Map<number, number>(),
    rects: PageRect[] = []
  const plain = (r: Rect): PageRect => ({ left: r.left, right: r.right, bottom: r.bottom, top: r.top })
  result.runs.forEach((r, i) => {
    if (!r.view.text.trim()) return
    rectOf.set(i, rects.length)
    rects.push(plain(r.bounds))
  })
  for (const o of result.obstacles) rects.push(plain(o))
  const models = editModels(
    offered.map((block) => ({
      block,
      runId: result.runs[block.members[0]].view.id,
      expectedText: result.runs[block.members[0]].view.text,
      ...blockSpace(result, block, rectOf),
    })),
  )
  return { digest: result.revision, runs, ...models, rects }
}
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
/** Which of `chars` other subsets of the paragraph's typefaces can write, as
 * fonts for the inline editor's live layout. The search runs only when a
 * character is actually missing, never when a document is opened. */
export async function findGlyphSources(input: Uint8Array, selection: SourceSelection, chars: readonly string[], bounds?: PageBounds) {
  if (!selection.runId.startsWith('mixed:') || chars.length > 64 || chars.some((c) => typeof c !== 'string' || Array.from(c).length !== 1)) fail(msg('sourceText.worker.badSearch'))
  const pageIndex = Number(selection.runId.split(':')[1]),
    result = await analyze(input, pageIndex, bounds)
  const index = result.runs.findIndex((r) => r.view.id === selection.runId),
    block = result.blocks.find((b) => b.members.includes(index))
  if (selection.digest !== result.revision || index < 0 || result.runs[index].view.text !== selection.expectedText || !block)
    fail(msg('sourceText.edit.stale'))
  const donors = await findDonors(result.doc, result.revision, blockFonts(block), chars)
  const fonts: EditFont[] = [], order: Donor[] = [], found: [string, number][] = []
  for (const c of chars) {
    const d = donors.get(c)
    if (!d) continue
    if (!order.includes(d)) order.push(d)
    found.push([c, order.indexOf(d)])
  }
  order.forEach((d) => fonts.push(donorFont(d.font, found.filter(([, i]) => order[i] === d).map(([c]) => c))))
  return { fonts, found, absent: chars.filter((c) => !donors.has(c)) }
}
