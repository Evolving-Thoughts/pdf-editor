// What „Text ändern“ needs to check a paragraph (T33.4): finding it again by its identity, whether a draft fits and why not,
// the inputs of the push plan, and what a taken-over change touched. The session runs the check with these; the panel uses
// the same pieces to draw its ways out. Framework-free (ADR-004).
import type { PageRect } from '../rects'
import { msg, type Msg } from '../../i18n'
import type { SourceAnalysis } from './client'
import { draftSpace, liveBlock, liveFont, type EditModel } from './editModel'
import { donorsFor, searchPhase, type GlyphSearch } from './glyphSearch'
import { inlineLayout, modelLimits, type BlockLimits, type FitStatus } from './inlineLayout'
import type { EditWay } from './mixedPdf'
import { limitsWithEdits, pushBlockers, type EditArea } from './paragraphLocks'
import { paragraphIdentity, type Way } from './paragraphFlow'
import { pushPlan, pushShift, type PushInput } from './pushDown'
import { union } from './space'

/** A paragraph's identity: its original text and the origin of its first line. The one place it is taken from a model. */
export const blockIdentity = (m: EditModel) => identityAfter(m)
/** The identity a paragraph has after a change: with its new text, or moved down by `shift`. */
export const identityAfter = (m: EditModel, { text = m.text, shift = 0 }: { text?: string; shift?: number } = {}) =>
  paragraphIdentity(text, m.lines[0].left, m.lines[0].baseline - shift)

export const unionBox = (boxes: readonly PageRect[]) => boxes.reduce<PageRect | undefined>((a, b) => (a ? union(a, b) : b), undefined)

/** Where a paragraph's new lines can go: below its last line, as wide as it may set. */
const reach = (m: EditModel) => ({ lastBaseline: m.lines.at(-1)!.baseline, leading: m.leading, left: Math.min(...m.slots.map(s => s.left)), right: Math.max(m.right, ...m.slots.map(s => s.right)) })

/** How a way out is told to the PDF edit. */
export const wayEdit = (way: Way): EditWay => (way.kind === 'tighten' ? { tighten: way.percent } : way.kind === 'push' ? { push: way.shift } : {})

/** Inputs of the push plan from the page analysis. Edits on the page are content that does not move: nothing may slide under
 *  them, and a paragraph under one stays. */
export function pushInputs(model: EditModel, models: readonly EditModel[], rects: readonly PageRect[], shift: number, areas: readonly EditArea[] = []): PushInput | null {
  const owned = new Set(models.flatMap(m => m.space.own))
  const items = models.filter(m => m !== model).flatMap(m => { const box = unionBox(m.space.own.map(i => rects[i])); return box ? [{ id: m.id, box, clip: m.space.clip }] : [] })
  const block = unionBox(model.space.own.map(i => rects[i]))
  return block ? { block, leading: model.leading, shift, items, fixed: [...rects.filter((_, i) => !owned.has(i)), ...areas.map(a => a.box)], limits: model.space.limits } : null
}

/** „Absätze darunter nachrücken“ for `lines` lines too many: offered with the smallest shift that `fits` (the paragraph laid
 *  out with `moved` lowered by `shift`); `blocked` when the paragraphs below could move without the edits on the page, `by`
 *  the edits that alone already keep them (empty: only several together); else the push plan's own reason, or not enough room
 *  for a layout that fits. */
export type PushWay =
  | { kind: 'offer'; shift: number; moved: string[]; free: number }
  | { kind: 'blocked'; by: EditArea[] }
  | { kind: 'refused'; reason: Msg }
  | { kind: 'notEnough' }
export function pushWay(model: EditModel, models: readonly EditModel[], rects: readonly PageRect[], lines: number, areas: readonly EditArea[], fits: (moved: readonly string[], shift: number) => boolean): PushWay {
  const planAt = (shift: number, obstacles: readonly EditArea[] = areas) => { const input = pushInputs(model, models, rects, shift, obstacles); return input ? pushPlan(input) : null }
  const shift = pushShift(lines, model.leading, s => { const plan = planAt(s); return !!plan?.ok && fits(plan.moved, s) })
  const plan = planAt(shift ?? lines * model.leading)
  if (shift !== null && plan?.ok) return { kind: 'offer', shift, moved: plan.moved, free: Math.floor(plan.room / model.leading) }
  if (plan && !plan.ok && planAt(lines * model.leading, [])?.ok)
    return { kind: 'blocked', by: pushBlockers(areas, only => !planAt(lines * model.leading, only)?.ok) }
  return plan && !plan.ok ? { kind: 'refused', reason: plan.reason } : { kind: 'notEnough' }
}

/** The fit of `model` with the paragraphs in `moved` lowered by `shift`. */
export function pushedLimits(model: EditModel, models: readonly EditModel[], rects: readonly PageRect[], moved: readonly string[], shift: number, areas: readonly EditArea[]): BlockLimits {
  const removed = new Set(models.filter(m => moved.includes(m.id)).flatMap(m => m.space.own))
  const extra = [...removed].map(i => ({ ...rects[i], bottom: rects[i].bottom - shift, top: rects[i].top - shift }))
  return limitsWithEdits({ room: model.room, pinned: model.pinned, slots: model.slots, space: draftSpace(model, rects, removed, extra) }, reach(model), areas)
}

/** The room a paragraph has on its page, with the edits lying there. */
export const limitsOf = (m: EditModel, rects: readonly PageRect[], areas: readonly EditArea[]) => limitsWithEdits(modelLimits(m, rects), reach(m), areas)

/** Everything a checked change touched, before and after, for the guard against edits on the page. */
export function touchedBy(model: EditModel, after: SourceAnalysis, moved: readonly EditModel[], shift: number): PageRect[] {
  const before = unionBox(model.slots)!, top = model.lines[0]
  const same = after.blocks.find(b => Math.abs(b.lines[0].left - top.left) < .01 && Math.abs(b.lines[0].baseline - top.baseline) < .01)
  // Not found again: everything the paragraph could have grown into counts as touched.
  const now = same ? unionBox(same.slots)! : { ...before, bottom: before.bottom - (model.room + 1) * model.leading }
  return [before, now, ...moved.map(m => { const box = unionBox(m.slots)!; return { ...box, bottom: box.bottom - shift } })]
}

const overCount = (status: { before: number; after: number; room: number }) => Math.max(1, status.after - status.before - status.room)

/** Why a layout does not fit, in a few words: for the flag at a paragraph left open. `searched`: missing characters were also
 *  looked for in the same typeface elsewhere in the document. */
export function fitReason(status: FitStatus | undefined, searched = false): Msg {
  if (!status || status.kind === 'wide') return msg('sourceText.fit.wide')
  switch (status.kind) {
    case 'overflow': return msg('sourceText.fit.tooLongShort', overCount(status))
    case 'limit': return status.reason
    case 'pinned': return msg('sourceText.fit.pinned')
    case 'missing': return msg('sourceText.fit.missing', status.chars ?? [], searched)
    case 'invalid': return status.chars?.length ? msg('sourceText.fit.invalid', status.chars) : msg('sourceText.fit.empty')
    default: return msg('sourceText.fit.otherwise')
  }
}

/** Whether a draft fits as typed: yes, not with its reason, or not known yet (a missing character is still looked for, or
 *  the paragraph is not on the page read: the PDF check decides). */
export type DraftFit = { kind: 'fits' } | { kind: 'open'; reason: Msg } | { kind: 'unknown' }

/** The draft laid out in its paragraph on the page read, with the edits on that page and the glyphs found elsewhere. */
export function draftFit(model: EditModel, text: string, analysis: SourceAnalysis, areas: readonly EditArea[], search: GlyphSearch): DraftFit {
  const fonts = analysis.fonts.map(liveFont), donors = donorsFor(search, model.id).map(liveFont)
  const view = inlineLayout(liveBlock(model, fonts, donors), text, limitsOf(model, analysis.rects, areas))
  if (view?.status.kind === 'ok') return { kind: 'fits' }
  const missing = view?.status.kind === 'missing' ? view.status.chars ?? [] : []
  const phase = missing.length ? searchPhase(search, model.id, missing) : null
  if (phase && phase !== 'absent') return { kind: 'unknown' }
  return { kind: 'open', reason: fitReason(view?.status, phase === 'absent') }
}
