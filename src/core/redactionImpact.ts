// What applying the pending redactions does to the edits on the affected pages, said before it happens.
// Framework-free (ADR-004).
import { COMMENT_PIN_SIZE, commentLabel, documentComments } from './comments'
import { foilItems, type Box, type FoilItem, type FoilKind } from './foil'
import type { Bounds } from './images/geometry'
import { isComment, type CommentOverlay, type EditorState } from './model'
import { knownCut, pageSize, type DocumentPage } from './pages'
import type { Redaction } from './redactions'
import type { AppliedCheck } from './pdf/redactionPipeline'
import { FALLBACK_SENTENCES, type FallbackReason, type PagePlan } from './redaction/removePlan'

/** The note beside a pin, as the page shows it at 100 %: its widest first line and its height, in page points. */
const NOTE_GAP = 4, NOTE_MAX_WIDTH = 200, NOTE_HEIGHT = 24

/** Near the right edge the note hangs to the left of its pin. */
export const commentNoteSide = (x: number, pageWidth: number): 'left' | 'right' => x > pageWidth * .6 ? 'left' : 'right'

const pinBox = (comment: CommentOverlay): Box => ({ x: comment.x, y: comment.y - COMMENT_PIN_SIZE, width: COMMENT_PIN_SIZE, height: COMMENT_PIN_SIZE })
const noteBox = (comment: CommentOverlay, page: Bounds): Box | null => {
  if (!comment.note.trim()) return null
  const x = commentNoteSide(comment.x, page.width) === 'left' ? comment.x - NOTE_GAP - NOTE_MAX_WIDTH : comment.x + COMMENT_PIN_SIZE + NOTE_GAP
  return { x, y: comment.y - NOTE_HEIGHT, width: NOTE_MAX_WIDTH, height: NOTE_HEIGHT }
}
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const touchedAreas = (comment: CommentOverlay, marks: readonly Redaction[], page: Bounds) => {
  const boxes = [pinBox(comment), noteBox(comment, page)].filter((box): box is Box => !!box)
  return marks.filter(mark => mark.pageId === comment.pageId && boxes.some(box => overlaps(box, mark)))
}

/** Whether the comment's pin or its note reaches into an area on its page: then it would tell what was blacked out. */
export function commentInRedaction(comment: CommentOverlay, marks: readonly Redaction[], page: Bounds): boolean {
  return touchedAreas(comment, marks, page).length > 0
}

export interface RedactionImpact {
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
  const drawn = (item: FoilItem) => item.target.type === 'overlay' && item.target.ids.some(id => burned?.has(id))
  const sizes = new Map(pages.map(page => [page.id, pageSize(page)]))
  const comments = onAffected.filter(isComment)
  const touched = new Map(comments.map(comment => [comment, touchedAreas(comment, marks, sizes.get(comment.pageId)!)]))
  const dropped = comments.filter(comment => touched.get(comment)!.length)
  return {
    pageIds, burned: additions.filter(drawn), editable: additions.filter(item => !drawn(item)), dropped, kept: comments.filter(comment => !dropped.includes(comment)),
    numbers: new Map(documentComments(state).map((comment, index) => [comment.id, index + 1])),
    touched: new Set(dropped.flatMap(comment => touched.get(comment)!.map(mark => mark.id))).size,
  }
}

/** Singular and plural as they read inside „… wird/werden fest in die Seite übernommen“, in the order the foil names them. */
const BURNED: [FoilKind, string, string][] = [
  ['textbox', 'Textfeld', 'Textfelder'],
  ['signature', 'Unterschrift', 'Unterschriften'],
  ['ink', 'Unterschrift oder Zeichnung', 'Unterschriften oder Zeichnungen'],
  ['symbol', 'Symbol', 'Symbole'],
  ['shape', 'Form', 'Formen'],
  ['marker', 'Markierung', 'Markierungen'],
  ['image', 'Bild', 'Bilder'],
  ['stamp', 'Stempel', 'Stempel'],
  ['label', 'Seitenbeschriftung', 'Seitenbeschriftungen'],
]
const listed = (parts: string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}` : parts[0]

/** One whole sentence per consequence, for the confirmation; empty when the pages carry no edits. */
export function redactionImpactLines(impact: RedactionImpact): string[] {
  const counts = BURNED.flatMap(([kind, one, many]) => {
    const count = impact.burned.filter(item => item.kind === kind).length
    return count ? [{ count, text: `${count} ${count === 1 ? one : many}` }] : []
  })
  const lines: string[] = []
  if (counts.length) {
    const single = counts.length === 1 && counts[0].count === 1
    lines.push(single ? `${counts[0].text} reicht in einen Bereich und wird fest in die Seite übernommen.` : `${listed(counts.map(part => part.text))} reichen in die Bereiche und werden fest in die Seite übernommen.`)
  }
  const editable = impact.editable.length
  if (editable) lines.push(editable === 1 ? '1 Ergänzung außerhalb der Bereiche bleibt bearbeitbar.' : `${editable} Ergänzungen außerhalb der Bereiche bleiben bearbeitbar.`)
  const dropped = [...impact.dropped].sort((a, b) => (impact.numbers.get(a.id) ?? 0) - (impact.numbers.get(b.id) ?? 0))
  const where = impact.touched === 1 ? 'im geschwärzten Bereich' : 'in geschwärzten Bereichen'
  if (dropped.length && dropped.length <= 3) {
    const names = listed(dropped.map(comment => commentLabel(impact.numbers.get(comment.id) ?? 0, comment.note)))
    lines.push(dropped.length === 1 ? `${names} liegt ${where} und entfällt.` : `${names} liegen ${where} und entfallen.`)
  } else if (dropped.length) lines.push(`${dropped.length} Kommentare ${where} entfallen: ${listed(dropped.map(comment => `#${impact.numbers.get(comment.id)}`))}.`)
  const kept = impact.kept.length
  if (kept) lines.push(kept === 1 ? '1 Kommentar bleibt als Kommentar erhalten.' : `${kept} Kommentare bleiben als Kommentar erhalten.`)
  return lines
}

/** The dry run in the dialog: one sentence for the precise pages, one per fallback reason with its pages. `pageIds` in document order. */
export function redactionPlanLines(plans: readonly PagePlan[], pageIds: readonly string[]): string[] {
  const number = (plan: PagePlan) => pageIds.indexOf(plan.pageId) + 1
  const precise = plans.filter(plan => plan.kind === 'precise').length, lines: string[] = []
  if (precise) lines.push(`${precise === 1 ? '1 Seite wird' : `${precise} Seiten werden`} genau geschwärzt. Text und Bilder daneben bleiben erhalten.`)
  const byReason = new Map<FallbackReason, number[]>()
  for (const plan of plans) if (plan.kind === 'raster') byReason.set(plan.reason, [...byReason.get(plan.reason) ?? [], number(plan)])
  const groups = [...byReason].map(([reason, numbers]) => ({ reason, numbers: numbers.sort((a, b) => a - b) })).sort((a, b) => a.numbers[0] - b.numbers[0])
  for (const { reason, numbers } of groups) {
    const one = numbers.length === 1, pages = listed(numbers.map(String))
    lines.push(one
      ? `Seite ${pages} wird zum Bild: ${FALLBACK_SENTENCES[reason].one} Text auf dieser Seite ist danach nicht mehr markier- oder durchsuchbar.`
      : `Seiten ${pages} werden zum Bild: ${FALLBACK_SENTENCES[reason].many} Text auf diesen Seiten ist danach nicht mehr markier- oder durchsuchbar.`)
  }
  return lines
}

/** For the export summary: „1 Seite geschwärzt · 2 Ergänzungen fest in die Seite übernommen“ (no longer editable apart from the page); empty without redacted pages. */
export function redactedPagesSummary(pages: readonly DocumentPage[]): string {
  const redacted = pages.filter(page => page.redacted)
  if (!redacted.length) return ''
  const burned = redacted.reduce((sum, page) => sum + (page.burned ?? 0), 0)
  return [
    redacted.length === 1 ? '1 Seite geschwärzt' : `${redacted.length} Seiten geschwärzt`,
    ...(burned ? [burned === 1 ? '1 Ergänzung fest in die Seite übernommen' : `${burned} Ergänzungen fest in die Seite übernommen`] : []),
  ].join(' · ')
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
export const CUT_WARNING = 'Schneidet ein Wort an'
export const cutAreasSentence = (areas: number) => areas === 1 ? '1 Bereich schneidet ein Wort an.' : `${areas} Bereiche schneiden ein Wort an.`

const NOT_CHECKED ='Nicht prüfen lässt sich Text in Bildern und eingescannten Seiten. Sieh dir die geschwärzten Seiten im Export an.'

/** For the export check: the cut areas, if any, and what was checked and what not; never „keine Probleme“. */
export function redactionCheckLines(check: RedactionCheck): { cut: string | null; checked: string } {
  const pageList = (indexes: number[]) => listed(indexes.map(index => String(index + 1)))
  const areas = check.cut.reduce((sum, page) => sum + page.areas, 0)
  const cut = !areas ? null
    : `${areas === 1 ? '1 Bereich' : `${areas} Bereiche`} auf Seite ${pageList(check.cut.map(page => page.pageIndex))} ${areas === 1 ? 'schneidet' : 'schneiden'} ein Wort an.`
  const known = check.unknown.length ? `Für Seite ${pageList(check.unknown)} ist nicht bekannt, ob ein Bereich ein Wort anschneidet.`
    : areas ? '' : 'Geprüft: Kein Schwärzungsbereich schneidet ein erkanntes Wort an.'
  return { cut, checked: [known, NOT_CHECKED].filter(Boolean).join(' ') }
}

const pagesNamed = (indexes: readonly number[]) => `${indexes.length === 1 ? 'Seite' : 'Seiten'} ${listed(indexes.map(index => String(index + 1)))}`

/** For the export check: the verification of the redaction again (Teil B); „wurde zum Bild“ only for fallback pages. */
export function appliedCheckLines(check: AppliedCheck | null | undefined): { raster: string | null; residue: string | null; checked: string | null } {
  if (!check) return { raster: null, residue: null, checked: null }
  const raster = check.raster.length ? `${pagesNamed(check.raster)} ${check.raster.length === 1 ? 'wurde' : 'wurden'} zum Bild.` : null
  const residue = check.residue.length
    ? `Die Gegenprüfung findet auf ${pagesNamed(check.residue)} wieder Inhalte unter ${check.residue.length === 1 ? 'einem geschwärzten Bereich' : 'geschwärzten Bereichen'}.`
    : null
  const clean = check.checked.filter(index => !check.residue.includes(index))
  const parts = [
    ...(clean.length ? [`Gegenprüfung: Unter den geschwärzten Bereichen auf ${pagesNamed(clean)} steht nichts mehr.`] : []),
    ...(check.skipped.length ? [`${pagesNamed(check.skipped)} ${check.skipped.length === 1 ? 'wurde' : 'wurden'} nach dem Schwärzen gedreht oder zugeschnitten, dort ließ sich die Gegenprüfung nicht wiederholen.`] : []),
  ]
  return { raster, residue, checked: parts.length ? parts.join(' ') : null }
}

/** For the panel: every redacted page, and how (Teil B „genau / als Bild geschwärzt“); a jump lands on the page. */
export function redactedPageItems(pages: readonly DocumentPage[]): FoilItem[] {
  return pages.flatMap((page, pageIndex) => page.redacted ? [{
    key: `redacted-${page.id}`, kind: 'redaction' as const, pageIndex, at: { x: 0, y: pageSize(page).height },
    target: { type: 'page' as const, id: page.id }, title: `Seite ${pageIndex + 1}`,
    detail: page.redaction?.as === 'precise' ? 'Genau geschwärzt' : 'Als Bild geschwärzt',
  }] : [])
}
