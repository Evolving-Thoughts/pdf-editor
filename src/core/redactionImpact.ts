// What applying the pending redactions does to the edits on the affected pages, said before it happens.
// Framework-free (ADR-004).
import { commentLabel, documentComments, touchedAreas } from './comments'
import { foilItems, type FoilItem } from './foil'
import { isComment, isField, type CommentOverlay, type EditorState, type FieldOverlay } from './model'
import { fieldInRedaction } from './redactions'
import { knownCut, pageSize, type DocumentPage } from './pages'
import type { AppliedCheck } from './pdf/redactionPipeline'
import { FALLBACK_SENTENCES, type FallbackReason, type PagePlan } from './redaction/removePlan'
import { msg, say, sayText, type Msg } from '../i18n'
import type { BurnedKind } from '../i18n/de/core/exporting'

interface RedactionImpact {
  /** The pages with an area. */
  pageIds: string[]
  /** Additions drawn into the pages because they reach into an area (known after the dry run). */
  burned: FoilItem[]
  /** Additions on those pages that stay editable; empty before the dry run. */
  editable: FoilItem[]
  /** Comments on those pages that fall away because they touch an area. */
  dropped: CommentOverlay[]
  /** How many areas the dropped comments touch, for „im geschwärzten Bereich“ or „in geschwärzten Bereichen“. */
  touched: number
  /** Comments on those pages that stay real comments. */
  kept: CommentOverlay[]
  /** Form fields an area touches: applying removes them with what they hold (T39.4); known before the dry run. */
  fields: FieldOverlay[]
  /** The number each comment's pin shows (reading order in the document). */
  numbers: ReadonlyMap<string, number>
}

/**
 * `burned`: the additions the dry run draws into the pages (`PreparedRedaction.burned`).
 * Without it nothing is said about additions yet: only the dry run knows which reach into an area.
 */
export function redactionImpact(state: EditorState, burned?: ReadonlySet<string>): RedactionImpact {
  const marks = state.redactions ?? [], pages = state.pages ?? []
  const pageIds = pages.filter(page => marks.some(mark => mark.pageId === page.id)).map(page => page.id), affected = new Set(pageIds)
  const onAffected = state.overlays.filter(overlay => affected.has(overlay.pageId))
  const additions = burned ? foilItems({ ...state, overlays: onAffected.filter(overlay => !isComment(overlay)), redactions: [] }).filter(item => item.target.type === 'overlay') : []
  const fields = onAffected.filter(isField).filter(field => fieldInRedaction(field, marks)), gone = new Set(fields.map(field => field.id))
  const drawn = (item: FoilItem) => item.target.type === 'overlay' && item.target.ids.some(id => burned?.has(id))
  const sizes = new Map(pages.map(page => [page.id, pageSize(page)]))
  const comments = onAffected.filter(isComment)
  const touched = new Map(comments.map(comment => [comment, touchedAreas(comment, marks, sizes.get(comment.pageId)!)]))
  const dropped = comments.filter(comment => touched.get(comment)!.length)
  return {
    pageIds, burned: additions.filter(drawn), editable: additions.filter(item => !drawn(item) && !(item.target.type === 'overlay' && item.target.ids.some(id => gone.has(id)))), dropped, fields, kept: comments.filter(comment => !dropped.includes(comment)),
    numbers: new Map(documentComments(state).map((comment, index) => [comment.id, index + 1])),
    touched: new Set(dropped.flatMap(comment => touched.get(comment)!.map(mark => mark.id))).size,
  }
}

/** The additions applying can draw into the pages, in the order the foil names them. */
const BURNED: readonly BurnedKind[] = ['textbox', 'signature', 'ink', 'symbol', 'shape', 'marker', 'image', 'stamp', 'label', 'watermark']

/** One whole sentence per consequence, for the confirmation; empty when the pages carry no edits. */
export function redactionImpactLines(impact: RedactionImpact): Msg[] {
  const counts = BURNED.flatMap(kind => {
    const count = impact.burned.filter(item => item.kind === kind).length
    return count ? [{ kind, count }] : []
  })
  const lines: Msg[] = []
  if (counts.length) lines.push(msg('export.impact.burned', counts))
  const editable = impact.editable.length
  if (editable) lines.push(msg('export.impact.editable', editable))
  const dropped = [...impact.dropped].sort((a, b) => (impact.numbers.get(a.id) ?? 0) - (impact.numbers.get(b.id) ?? 0))
  if (dropped.length && dropped.length <= 3) lines.push(msg('export.impact.dropped', dropped.map(comment => sayText(commentLabel(impact.numbers.get(comment.id) ?? 0, comment.note))), impact.touched))
  else if (dropped.length) lines.push(msg('export.impact.droppedMany', dropped.map(comment => impact.numbers.get(comment.id) ?? 0), impact.touched))
  if (impact.fields.length) lines.push(msg('export.impact.fields', impact.fields.map(field => field.name)))
  const kept = impact.kept.length
  if (kept) lines.push(msg('export.impact.kept', kept))
  return lines
}

/** The dry run in the dialog: one sentence for the precise pages, one per fallback reason with its pages, one when fillable fields go with them. `pageIds` in document order. */
export function redactionPlanLines(plans: readonly PagePlan[], pageIds: readonly string[], withFields: ReadonlySet<string> = new Set()): Msg[] {
  const number = (plan: PagePlan) => pageIds.indexOf(plan.pageId) + 1
  const precise = plans.filter(plan => plan.kind === 'precise').length, lines: Msg[] = []
  if (precise) lines.push(msg('export.plan.precise', precise))
  const byReason = new Map<FallbackReason, number[]>()
  for (const plan of plans) if (plan.kind === 'raster') byReason.set(plan.reason, [...byReason.get(plan.reason) ?? [], number(plan)])
  const groups = [...byReason].map(([reason, numbers]) => ({ reason, numbers: numbers.sort((a, b) => a - b) })).sort((a, b) => a.numbers[0] - b.numbers[0])
  for (const { reason, numbers } of groups) lines.push(msg('export.plan.raster', numbers, numbers.length === 1 ? FALLBACK_SENTENCES[reason].one : FALLBACK_SENTENCES[reason].many))
  const fields = plans.filter(plan => plan.kind === 'raster' && withFields.has(plan.pageId)).map(number).sort((a, b) => a - b)
  if (fields.length) lines.push(msg('export.plan.rasterFields', fields))
  return lines
}

/** For the export summary: „1 Seite geschwärzt · 2 Ergänzungen fest in die Seite übernommen“ (no longer editable apart from the page), in the chosen language; empty without redacted pages. */
export function redactedPagesSummary(pages: readonly DocumentPage[]): string {
  const redacted = pages.filter(page => page.redacted)
  if (!redacted.length) return ''
  const burned = redacted.reduce((sum, page) => sum + (page.burned ?? 0), 0)
  return [msg('export.summary.pages', redacted.length), ...(burned ? [msg('export.summary.burned', burned)] : [])].map(part => say(part)).join(' · ')
}

export interface RedactionCheck {
  /** How many pages are redacted. */
  pages: number
  /** Pages whose areas cut text when they were applied (glyphs, or a word or number group only partly): remnants may stay readable. */
  cut: { pageIndex: number; areas: number }[]
  /** Redacted pages for which that is not known (redacted before it was measured). */
  unknown: number[]
}

/** What the export check can say about the redaction; null without redacted pages. */
export function redactionCheck(pages: readonly DocumentPage[]): RedactionCheck | null {
  const redacted = pages.flatMap((page, pageIndex) => page.redacted ? [{ page, pageIndex }] : [])
  if (!redacted.length) return null
  return {
    pages: redacted.length,
    cut: redacted.flatMap(({ page, pageIndex }) => { const cut = knownCut(page.cut); return cut ? [{ pageIndex, areas: cut }] : [] }),
    unknown: redacted.flatMap(({ page, pageIndex }) => knownCut(page.cut) === undefined ? [pageIndex] : []),
  }
}

/** One wording for an area that cuts text, glyphs in height or a word at its end: label, dialog, bar and export (T26.13). */
export const CUT_WARNING = msg('export.cutWarning')
export const cutAreasSentence = (areas: number) => msg('export.cutAreas', areas)

const NOT_CHECKED = msg('export.notChecked')
const numbered = (indexes: readonly number[]) => indexes.map(index => index + 1)

/** For the export check: the cut areas, if any, and what was checked and what not, one sentence each; never „keine Probleme“. */
export function redactionCheckLines(check: RedactionCheck): { cut: Msg | null; checked: Msg[] } {
  const areas = check.cut.reduce((sum, page) => sum + page.areas, 0)
  const cut = areas ? msg('export.cutOnPages', areas, numbered(check.cut.map(page => page.pageIndex))) : null
  const known = check.unknown.length ? msg('export.cutUnknown', numbered(check.unknown)) : areas ? null : msg('export.cutNone')
  return { cut, checked: known ? [known, NOT_CHECKED] : [NOT_CHECKED] }
}

/** For the export check: the verification of the redaction again (Teil B); „wurde zum Bild“ only for fallback pages. */
export function appliedCheckLines(check: AppliedCheck | null | undefined): { raster: Msg | null; residue: Msg | null; checked: Msg[] } {
  if (!check) return { raster: null, residue: null, checked: [] }
  const raster = check.raster.length ? msg('export.applied.raster', numbered(check.raster)) : null
  const residue = check.residue.length ? msg('export.applied.residue', numbered(check.residue)) : null
  const clean = check.checked.filter(index => !check.residue.includes(index))
  const checked = clean.length ? [msg('export.applied.clean', numbered(clean))] : []
  return { raster, residue, checked }
}

/** For the panel: every redacted page, and how (Teil B „genau / als Bild geschwärzt“); a jump lands on the page. */
export function redactedPageItems(pages: readonly DocumentPage[]): FoilItem[] {
  return pages.flatMap((page, pageIndex) => page.redacted ? [{
    key: `redacted-${page.id}`, kind: 'redaction' as const, pageIndex, at: { x: 0, y: pageSize(page).height },
    target: { type: 'page' as const, id: page.id }, title: msg('export.page', pageIndex + 1),
    detail: page.redaction?.as === 'precise' ? msg('export.redactedPrecise') : msg('export.redactedRaster'),
  }] : [])
}
