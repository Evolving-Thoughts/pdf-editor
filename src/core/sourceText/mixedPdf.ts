/** Page-scoped content adapter. Original operators/resources/tags are preserved;
 * only one supported text-show operand is replaced. Unknown painting fails the
 * selected page, never an unrelated page. This is not a general PDF interpreter. */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib'
import { fail } from './refusal'
import { MessageError, msg } from '../../i18n'
import type { SourceRun, SourceSelection } from './sourceTypes'
import { supportedSourceText } from './encoding'
import { blockedBy, contains, overlap, separation, slotBox, union } from './space'
import type { BlockSpace } from './space'
import type { PageRect } from '../rects'
import { pageRect } from './sourceGeometry'
import type { Rect } from './sourceGeometry'
import { glyphs } from './contentState'
import type { Run } from './contentState'
import { blockEligible, editable, offeredBlocks } from './eligibility'
export { textString } from './contentState'
import { checkedBounds } from './checkedBounds'
import { readDocument } from './readDocument'
import { structureLocks } from './structureLocks'
import { readContent } from './readContent'
import type { PageBounds } from './checkedBounds'
export type { PageBounds } from './checkedBounds'
export { MAX_KEEP_OUT } from './checkedBounds'
import {
  buildBlocks,
  emitBlock,
  hidden,
  glyphBox,
  inkBox,
  layoutEdit,
  pdfNumber,
  placeLine,
} from './mixedBlocks'
import type { BlockGlyph, BlockInput, PlacedLine, SourceBlock } from './mixedBlocks'
import { donorFont, editModels } from './editModel'
import type { EditFont } from './editModel'
import { tightenBlock } from './tighten'
import { pushPlan } from './pushDown'
import { findDonors } from './sameFont'
import type { Donor } from './sameFont'

const n = PDFName.of
export { fail }
export async function analyze(input: Uint8Array, pageIndex: number, given?: PageBounds) {
  const bounds = checkedBounds(given)
  const { doc, page, revision } = await readDocument(input, pageIndex)
  const structure = structureLocks(doc, page),
    { mcidOwner } = structure
  const { runs, obstacles, annotationCount, barriers, refs } = await readContent(doc, page, pageIndex, bounds, structure)
  const inputs: BlockInput[] = runs.map((run, index) => {
    const scale = run.scale ?? 1
    return {
      index,
      codes: run.codes,
      chars: run.actual !== undefined ? [run.actual] : run.codes.map((c) => run.font.decode.get(c) ?? '\ufffd'),
      actual: run.actual !== undefined,
      adjustments: run.adjustments,
      font: run.font,
      fontRaw: run.fontRaw,
      fill: run.fill,
      tf: run.state.size,
      tc: run.state.tc,
      tw: run.state.tw,
      scale,
      size: run.state.size * scale,
      x: run.view.x,
      baseline: run.view.baseline,
      advance: run.advance * scale,
      eligible: blockEligible(run),
      key: [
        run.mcid !== undefined && mcidOwner.has(run.mcid) ? `e${mcidOwner.get(run.mcid)}` : run.mc,
        run.paint,
        JSON.stringify(run.clip ?? null),
        run.state.ctm.join(','),
        run.state.tm.slice(0, 4).join(','),
        run.state.gs,
      ].join('|'),
      tagged: run.tagged,
    }
  })
  const blocks = buildBlocks(inputs, pageIndex, [...obstacles.slice(0, annotationCount), ...barriers])
  // Edges new text must stay inside: the page's own boxes and the part the app shows.
  const limits: Rect[] = [...[page.getMediaBox(), page.getCropBox()].map(pageRect), ...(bounds.frame ? [bounds.frame] : [])]
  return { doc, page, runs, obstacles, revision, refs, blocks, inputs, limits, bounds }
}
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
/** Free space for the inline editor: the display estimate (`room`, `limit`)
 * and the exact rule inputs (`space`) that the worker check also uses. */
function blockSpace(result: Analysis, block: SourceBlock, rectOf: Map<number, number>) {
  const ctx = layoutContext(result, block, block.glyphs)
  const last = block.lines.at(-1)!,
    left = Math.min(...block.lines.map((l) => l.left))
  let room = 0
  if (block.leading > 0)
    for (let j = 1; j <= 8; j++) {
      const baseline = last.baseline - j * block.leading
      const rect = { left, right: block.right, bottom: baseline + ctx.bandBottom, top: baseline + ctx.bandTop }
      if (ctx.blocked(rect, undefined)) break
      room = j
    }
  // Growth to the right of a single line until the protected distance.
  const slot = ctx.oldSlots[0]
  let limit = Math.min(...ctx.limits.map((l) => l.right), ctx.clip?.right ?? Infinity)
  if (block.lines.length > 1) limit = Math.min(limit, block.right)
  else
    for (const other of ctx.others) {
      if (overlap(slot, other) || other.top <= slot.bottom || other.bottom >= slot.top || other.left < slot.right) continue
      limit = Math.min(limit, other.left - Math.min(3, separation(slot, other)))
    }
  // Glyphs under links, highlights or underlines stay fixed (see previewBlock).
  const pinned: number[] = []
  if (ctx.decorations.length) {
    const original = block.lines.map((l) => ({ ...l, ...placeLine(block.glyphs, l.from, l.to, l.left) }))
    for (const b of glyphBoxes(block.glyphs, original))
      if (b.orig >= 0 && ctx.decorations.some((d) => overlap(b.box, d))) pinned.push(b.orig)
  }
  const { limits, clip, whole, leading, bandBottom, bandTop } = ctx.space
  const own = block.members.map((i) => rectOf.get(i)).filter((i): i is number => i !== undefined)
  return { room, limit, slots: ctx.oldSlots, pinned, space: { limits, clip, whole, leading, bandBottom, bandTop, own } }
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

export type Analysis = Awaited<ReturnType<typeof analyze>>
interface ExpectedRun { text: string; fontName: string; fontRaw: string; fill: string; x: number; baseline: number; advance?: number; lead?: number }

/** What a run untouched by an edit must still look like afterwards. */
const expectedRun = (r: Analysis['runs'][number]): ExpectedRun => ({
  text: r.view.text, fontName: r.view.fontName, fontRaw: r.fontRaw, fill: r.fill, x: r.view.x, baseline: r.view.baseline, advance: r.advance, lead: r.adjustments[0] ?? 0,
})

/** Every edit ends here: the written PDF is analyzed again and has to match, text by text. */
function verifyResult(checked: Analysis, expected: readonly ExpectedRun[], obstacles: Analysis['obstacles']) {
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
/** Replace changed content streams in place when unshared, copy-on-write otherwise. */
function writeStreams(
  doc: PDFDocument,
  page: Analysis['page'],
  refs: Analysis['refs'],
  changes: { stream: Run['stream']; text: string }[],
) {
  const newRefs = [...refs]
  let replaced = false
  for (const { stream, text } of changes) {
    let uses = 0
    for (const p of doc.getPages()) {
      const c = p.node.get(n('Contents')),
        v = doc.context.lookup(c),
        values = v instanceof PDFArray ? v.asArray() : c ? [c] : []
      uses += values.filter((r) => r.toString() === stream.ref.toString()).length
    }
    if (uses === 1) doc.context.assign(stream.ref, doc.context.flateStream(text))
    else {
      newRefs[stream.index] = doc.context.register(doc.context.flateStream(text))
      replaced = true
    }
  }
  if (replaced) page.node.set(n('Contents'), doc.context.obj(newRefs))
}
/** Operators that a replaced ' or " show still has to perform. */
const showPrefix = (r: Run) =>
  r.op === "'"
    ? 'T* '
    : r.op === '"'
      ? `${pdfNumber(r.quote!.aw)} Tw ${pdfNumber(r.quote!.ac)} Tc T* `
      : ''
/** An invisible show with the same text-space advance as `dx`. */
const advanceShow = (r: Run, dx: number) =>
  `[${pdfNumber((-dx * 1000) / (r.state.size * r.state.hz))}] TJ\n`

/** Geometry shared by the worker check and the inline fit display. */
function layoutContext(result: Analysis, block: SourceBlock, edited: readonly BlockGlyph[], moved?: { members: ReadonlySet<number>; dy: number }) {
  const { runs, obstacles } = result
  const members = new Set(block.members)
  let bandBottom = 0,
    bandTop = 0
  for (const g of [...block.glyphs, ...edited]) {
    bandBottom = Math.min(bandBottom, (g.font.bbox[1] * g.size) / 1000)
    bandTop = Math.max(bandTop, (g.font.bbox[3] * g.size) / 1000)
  }
  // Existing line slots keep origin and baseline. They are compared as
  // full-font bands from the unchanged origin, so glyph side bearings and
  // ascender/descender differences are not treated as movement; only a longer
  // line can approach other content. New lines below use real ink boxes.
  const slot = (left: number, baseline: number, right: number): Rect => slotBox({ bandBottom, bandTop }, left, baseline, right)
  const oldBoxes = block.lines.map((line) => {
    let r: Rect | undefined
    for (const i of line.runs)
      if (runs[i].view.text.trim()) r = r ? union(r, runs[i].bounds) : runs[i].bounds
    return r
  })
  const oldSlots = block.lines.map((l, i) =>
    slot(l.left, l.baseline, Math.max(placeLine(block.glyphs, l.from, l.to, l.left).extent, oldBoxes[i]?.right ?? -Infinity)),
  )
  const whole = oldBoxes.reduce<Rect | undefined>((a, b) => (a && b ? union(a, b) : (a ?? b)), undefined)
  const lower = (r: Rect): Rect => (moved ? { ...r, bottom: r.bottom - moved.dy, top: r.top - moved.dy } : r)
  const others = [
    ...runs.flatMap((r, i) => (!members.has(i) && r.view.text.trim() ? [moved?.members.has(i) ? lower(r.bounds) : r.bounds] : [])),
    ...obstacles,
  ]
  // Glyph overhangs that the original clip already cut (e.g. a side bearing
  // left of a column clip) stay as they were; nothing new may be cut.
  const ownClip = runs[block.members[0]].clip
  const clip = ownClip && whole ? union(ownClip, whole) : ownClip,
    limits = result.limits
  const space: BlockSpace = { limits, clip, whole, leading: block.leading, bandBottom, bandTop, others }
  const background = (o: Rect) => !!whole && contains(o, whole)
  const blocked = (rect: Rect, old: Rect | undefined, ink = rect) => blockedBy(space, rect, old, ink)
  // Decorations: painted or annotated areas inside the paragraph (code
  // backgrounds, underlines, links). The text under them must not move.
  const decorations = obstacles.filter((o) => o.decor && !background(o) && oldSlots.some((s) => overlap(s, o)))
  return { bandBottom, bandTop, slot, oldSlots, others, clip, limits, blocked, decorations, space }
}
/** Per-glyph boxes of a laid-out block (ink, or a low band for blanks). */
function glyphBoxes(glyphs: readonly BlockGlyph[], lines: readonly PlacedLine[]) {
  const out: { orig: number; x: number; baseline: number; box: Rect }[] = []
  for (const line of lines)
    for (let k = line.from; k < line.to; k++) {
      if (hidden(glyphs, k, line.to)) continue
      const g = glyphs[k],
        x = line.positions[k - line.from]
      const box = g.char.trim()
        ? glyphBox(g, x, line.baseline)
        : { left: x, right: x + g.width, bottom: line.baseline - 0.25 * g.size, top: line.baseline + 0.5 * g.size }
      out.push({ orig: g.orig, x, baseline: line.baseline, box })
    }
  return out
}
/** Ways to fit a paragraph the person chose: character spacing a few percent
 * tighter, or the following paragraphs of the column moved down by `push` pt. */
export interface EditWay { tighten?: number; push?: number }

/** Union of a block's painted runs and its clip (as the inline editor sees them). */
function blockArea(result: Analysis, block: SourceBlock) {
  let whole: Rect | undefined
  for (const i of block.members) if (result.runs[i].view.text.trim()) whole = whole ? union(whole, result.runs[i].bounds) : result.runs[i].bounds
  const own = result.runs[block.members[0]].clip
  return { whole, clip: own && whole ? union(own, whole) : own }
}
/** The paragraphs that move down with `block` (see pushPlan), from the same
 * inputs the inline preview uses: offered blocks, other text, obstacles. */
function planPush(result: Analysis, block: SourceBlock, shift: number) {
  const { offered } = offeredBlocks(result)
  const inBlock = new Set(offered.flatMap((b) => b.members))
  const items = offered.filter((b) => b !== block).flatMap((b) => {
    const { whole, clip } = blockArea(result, b)
    return whole ? [{ id: b.id, box: whole, clip, block: b }] : []
  })
  const fixed = [...result.runs.filter((r, i) => !inBlock.has(i) && r.view.text.trim()).map((r) => r.bounds), ...result.obstacles]
  const own = blockArea(result, block).whole
  if (!own) fail(msg('sourceText.edit.paragraphUnproved'))
  const plan = pushPlan({ block: own, leading: block.leading, shift, items, fixed, limits: result.limits })
  if (!plan.ok) fail(plan.reason)
  return plan.moved.map((id) => items.find((i) => i.id === id)!.block)
}
/** Emission of one laid-out block at its first member; every other member
 * show is replaced by an invisible show of the same advance and the text
 * state of the first member is restored afterwards. */
function emitAt(result: Analysis, block: SourceBlock, glyphs: readonly BlockGlyph[], placed: readonly PlacedLine[]) {
  const { runs } = result
  const first = runs[block.members[0]],
    ctm = first.state.ctm,
    det = ctm[0] * ctm[3] - ctm[1] * ctm[2]
  const emitted = emitBlock(glyphs, placed, {
    linear: first.state.tm.slice(0, 4),
    toText: (x, y) => {
      const X = x - ctm[4],
        Y = y - ctm[5]
      return [(ctm[3] * X - ctm[2] * Y) / det, (-ctm[1] * X + ctm[0] * Y) / det]
    },
    toPage: (e, f) => [ctm[0] * e + ctm[2] * f + ctm[4], ctm[1] * e + ctm[3] * f + ctm[5]],
  })
  const restore =
    `${first.fontRaw} ${pdfNumber(first.state.size)} Tf\n${first.fill}\n` +
    `${pdfNumber(first.state.tc)} Tc\n${pdfNumber(first.state.tw)} Tw\n` +
    `${first.state.lm.map(pdfNumber).join(' ')} Tm\n` +
    advanceShow(first, first.state.dx + first.advance)
  const edits = block.members.map((index, i) => {
    const r = runs[index]
    // Operands may directly follow an operator (e.g. `0.2 Tc[...]TJ`): always delimit.
    return { stream: r.stream, start: r.token.start, end: r.end, text: i ? ` ${showPrefix(r)}${advanceShow(r, r.advance)}` : `\n${emitted.content}${restore}` }
  })
  return { expected: emitted.expected, edits }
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
/** Fonts of the block whose typeface may lend a missing character. */
const blockFonts = (block: SourceBlock) => [...new Set(block.glyphs.filter((g) => !g.actual).map((g) => g.font))]
interface FontResource { raw: string; value: PDFRef | PDFDict }
/** T21.8: the block's own fonts first; a character they lack is taken from
 * another subset of the same typeface in this document (sameFont.ts), placed
 * on the page as an additional font resource. The re-analysis then proves the
 * new show like any other: text, font name, resource, position, advance. */
async function layoutWithDonors(result: Analysis, block: SourceBlock, replacement: string) {
  let target = block,
    layout = layoutEdit(target, replacement)
  const resources: FontResource[] = [], tried = new Set<string>()
  while (!layout.ok && layout.reason === 'char' && !tried.has(layout.char) && tried.size < 16) {
    tried.add(layout.char)
    const donor = (await findDonors(result.doc, result.revision, blockFonts(block), [layout.char])).get(layout.char)
    if (!donor) break
    if (!target.donors?.some((d) => d.font === donor.font))
      target = { ...target, donors: [...(target.donors ?? []), { font: donor.font, fontRaw: donorResource(result, donor, resources) }] }
    layout = layoutEdit(target, replacement)
  }
  return { layout, resources }
}
function donorResource(result: Analysis, donor: Donor, resources: FontResource[]) {
  const pages = result.doc.getPages(),
    value = pages[donor.page]?.node.Resources()?.lookupMaybe(n('Font'), PDFDict)?.get(n(donor.key))
  if (!value) fail(msg('sourceText.edit.donorGone'))
  const own = result.page.node.Resources()?.lookupMaybe(n('Font'), PDFDict)
  for (const [key, existing] of own?.entries() ?? [])
    if (existing === value || (value instanceof PDFRef && existing instanceof PDFRef && existing.toString() === value.toString())) return key.toString()
  const taken = new Set([...(own?.keys() ?? []).map((k) => k.toString()), ...resources.map((r) => r.raw)])
  let i = 0
  while (taken.has(`/T21F${i}`)) i++
  const resource = { raw: `/T21F${i}`, value: value instanceof PDFRef ? value : result.doc.context.register(value as PDFDict) }
  resources.push(resource)
  return resource.raw
}
/** Copy-on-write: only this page gets the additional fonts, shared or inherited resources stay. */
function addFontResources(result: Analysis, resources: readonly FontResource[]) {
  if (!resources.length) return
  const { doc, page } = result,
    current = page.node.Resources(),
    fonts = current?.lookupMaybe(n('Font'), PDFDict)
  const nextFonts = fonts ? fonts.clone(doc.context) : doc.context.obj({})
  for (const r of resources) nextFonts.set(n(r.raw.slice(1)), r.value)
  const next = current ? current.clone(doc.context) : doc.context.obj({})
  next.set(n('Font'), nextFonts)
  page.node.set(n('Resources'), next)
}
/** A moved paragraph must look exactly as before, only `dy` lower. */
function verifyMoved(checked: Analysis, b: SourceBlock, dy: number) {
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
