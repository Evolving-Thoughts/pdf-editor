/** Planning a paragraph edit: the free space around a block, the layout with donor fonts for missing
 * characters, and the paragraphs that move down when the person chose to push. */
import { PDFDict, PDFName, PDFRef } from 'pdf-lib'
import { msg } from '../../i18n'
import type { Analysis } from './analysis'
import { offeredBlocks } from './eligibility'
import { glyphBox, hidden, layoutEdit, placeLine } from './mixedBlocks'
import type { BlockGlyph, PlacedLine, SourceBlock } from './mixedBlocks'
import { pushPlan } from './pushDown'
import { fail } from './refusal'
import { findDonors } from './sameFont'
import type { Donor } from './sameFont'
import type { Rect } from './sourceGeometry'
import { blockedBy, contains, overlap, separation, slotBox, union } from './space'
import type { BlockSpace } from './space'
import type { FontResource } from './writeContent'

const n = PDFName.of

/** Geometry shared by the worker check and the inline fit display. */
export function layoutContext(result: Analysis, block: SourceBlock, edited: readonly BlockGlyph[], moved?: { members: ReadonlySet<number>; dy: number }) {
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
export function glyphBoxes(glyphs: readonly BlockGlyph[], lines: readonly PlacedLine[]) {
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
export function planPush(result: Analysis, block: SourceBlock, shift: number) {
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
/** Free space for the inline editor: the display estimate (`room`, `limit`)
 * and the exact rule inputs (`space`) that the worker check also uses. */
export function blockSpace(result: Analysis, block: SourceBlock, rectOf: Map<number, number>) {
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
/** Fonts of the block whose typeface may lend a missing character. */
export const blockFonts = (block: SourceBlock) => [...new Set(block.glyphs.filter((g) => !g.actual).map((g) => g.font))]
/** T21.8: the block's own fonts first; a character they lack is taken from
 * another subset of the same typeface in this document (sameFont.ts), placed
 * on the page as an additional font resource. The re-analysis then proves the
 * new show like any other: text, font name, resource, position, advance. */
export async function layoutWithDonors(result: Analysis, block: SourceBlock, replacement: string) {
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
