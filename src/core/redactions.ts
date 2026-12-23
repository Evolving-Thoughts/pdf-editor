import type { Command } from './commands'
import { cloneOverlay, createId, isComment, isField, type EditorState, type FieldOverlay, type Overlay, type StrokePoint } from './model'
import { commentInRedaction } from './comments'
import { knownCut, pageSize, type DocumentPage, type PageSource } from './pages'
import { MessageError, msg, type Msg } from '../i18n'
/** Where a pending area comes from (V2): `text` from a text selection or a search hit, `drawn` with the tool Schwärzen. Missing: drawn. */
type RedactionOrigin = 'text' | 'drawn'
/** `initials` (T39.12): the area leaves the first letter of a name standing on purpose; its edge in the word is no cut. */
type RedactionKeep = 'initials'
/** How far, in page points, an area was cut short above and below (for turned text beside it, `left` and `right`) because other
 *  text stands there. Glyphs are removed whole, so the area is enough for text; where pixels show the word (scans, page images)
 *  this much more is painted. */
export interface PixelMargin { above: number; below: number; left?: number; right?: number }
/** The area as far as pixels are painted, in page coordinates with the origin at the bottom. */
export const withMargin = <T extends { x: number; y: number; width: number; height: number }>(area: T, { above, below, left = 0, right = 0 }: PixelMargin): T =>
  ({ ...area, x: area.x - left, y: area.y - below, width: area.width + left + right, height: area.height + above + below })
export interface Redaction { id: string; pageId: string; x: number; y: number; width: number; height: number; fill: 'black' | 'white'; origin?: RedactionOrigin; keep?: RedactionKeep; margin?: PixelMargin
  /** Moved or resized by hand: it no longer means one line of text, so all it lies on goes. */
  adjusted?: boolean
  /** Taken as it stands, once the check found text left under it: every letter goes whose stated box it touches. */
  exact?: boolean }
export function createRedaction(pageId: string, start: StrokePoint, end: StrokePoint, size: { width: number; height: number }, fill: Redaction['fill']): Redaction | null {
  const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value))
  const x1 = clamp(start.x, size.width), x2 = clamp(end.x, size.width), y1 = clamp(start.y, size.height), y2 = clamp(end.y, size.height)
  const x = Math.min(x1, x2), y = Math.min(y1, y2), width = Math.abs(x2 - x1), height = Math.abs(y2 - y1)
  if (![x, y, width, height].every(Number.isFinite) || width < 2 || height < 2) return null
  return { id: createId(), pageId, x, y, width, height, fill, origin: 'drawn' }
}
/** Replaces the pending areas as one step; the UI goes through PendingRedactions, which names each intent. */
export function replaceRedactions(state: EditorState, next: readonly Redaction[], label: Msg = msg('export.undo.edit')): Command {
  const before = structuredClone(state.redactions), after = structuredClone(next) as Redaction[]
  return { label, apply: s => { s.redactions = structuredClone(after) }, revert: s => { s.redactions = structuredClone(before) } }
}
/** An area placed by hand means what lies under it, not the line of text it came from. */
function byHand(mark: Redaction): Redaction {
  const placed: Redaction = { ...mark, adjusted: true }
  delete placed.margin
  return placed
}
export function moveRedaction(mark: Redaction, dx: number, dy: number, size: { width: number; height: number }): Redaction {
  return { ...byHand(mark), x: Math.max(0, Math.min(size.width - mark.width, mark.x + dx)), y: Math.max(0, Math.min(size.height - mark.height, mark.y + dy)) }
}
export function resizeRedaction(mark: Redaction, corner: 'nw' | 'ne' | 'sw' | 'se', dx: number, dy: number, size: { width: number; height: number }): Redaction {
  const east = corner.endsWith('e'), north = corner.startsWith('n')
  const anchorX = east ? mark.x : mark.x + mark.width, anchorY = north ? mark.y : mark.y + mark.height
  const width = Math.max(2, Math.min(east ? size.width - anchorX : anchorX, mark.width + (east ? dx : -dx)))
  const height = Math.max(2, Math.min(north ? size.height - anchorY : anchorY, mark.height + (north ? dy : -dy)))
  // Pulled only along its line it keeps meaning that line; cut short at its sides, its line runs up or down the page.
  const { above = 0, below = 0, left = 0, right = 0 } = mark.margin ?? {}, upright = left + right > 0 && above + below === 0
  return { ...((upright ? width === mark.width : height === mark.height) ? mark : byHand(mark)), x: east ? anchorX : anchorX - width, y: north ? anchorY : anchorY - height, width, height }
}
export function validateRedactions(marks: Redaction[], pages: DocumentPage[]) {
  if (!marks.length) throw new MessageError(msg('export.noArea'))
  for (const mark of marks) {
    const page = pages.find(p => p.id === mark.pageId)
    if (!page || page.hasXfa) throw new MessageError(msg('export.pageMissing'))
    const size = pageSize(page)
    if (![mark.x, mark.y, mark.width, mark.height].every(Number.isFinite) || mark.x < 0 || mark.y < 0 || mark.width < 2 || mark.height < 2 || mark.x + mark.width > size.width + 1e-6 || mark.y + mark.height > size.height + 1e-6 || !['black', 'white'].includes(mark.fill) || (mark.margin && ![mark.margin.above, mark.margin.below, mark.margin.left ?? 0, mark.margin.right ?? 0].every(v => Number.isFinite(v) && v >= 0))) throw new MessageError(msg('export.invalidArea'))
  }
}
/** The label of the step that applies the pending areas: Rückgängig right after it brings them back. */
export const APPLY_REDACTION = msg('export.undo.apply')

/** What a prepared redaction hands over to the editor (PreparedRedaction). */
interface RedactionResult {
  source: PageSource; replacements: DocumentPage[]; newText: Overlay[]; burned?: readonly string[]
  /** The areas as applied (more than the pending ones where words were made whole): which fields and comments go follows these. */
  marks?: readonly Redaction[]
}

/** A form field (T39.4) is never drawn into the page: one an area touches goes with what it holds, like a comment. */
export const fieldInRedaction = (field: FieldOverlay, marks: readonly Redaction[]) => marks.some(m => m.pageId === field.pageId
  && m.x < field.x + field.width && field.x < m.x + m.width && m.y < field.y + field.height && field.y < m.y + m.height)

/** Additions drawn into the pages (`burned`, they reached into an area) go, all others stay additions; comments
 * touching an area go, the others stay. `cut` counts the areas that cut page text per page (pages missing from it were not measured). */
export function applyRedactionResult(state: EditorState, result: RedactionResult, cut: ReadonlyMap<string, number> = new Map()): Command {
  const { source, replacements, newText } = result, burned = new Set(result.burned ?? [])
  const pending = state.redactions ?? [], marks = result.marks ?? pending, affected = new Set(marks.map(m => m.pageId)), sizes = new Map((state.pages ?? []).map(p => [p.id, pageSize(p)]))
  const stays = (o: Overlay) => !burned.has(o.id) && !(isComment(o) && affected.has(o.pageId) && commentInRedaction(o, marks, sizes.get(o.pageId)!))
    && !(isField(o) && fieldInRedaction(o, marks))
  const burnedOn = new Map<string, number>()
  for (const o of state.overlays) if (burned.has(o.id)) burnedOn.set(o.pageId, (burnedOn.get(o.pageId) ?? 0) + 1)
  const earlier = new Map((state.pages ?? []).map(p => [p.id, p]))
  const cutSoFar = (id: string) => {
    const page = earlier.get(id), measured = cut.get(id)
    if (measured === undefined || (page?.redacted && knownCut(page.cut) === undefined)) return undefined
    return (knownCut(page?.cut) ?? 0) + measured
  }
  const rebuilt = replacements.map(p => affected.has(p.id) ? { ...p, burned: (earlier.get(p.id)?.burned ?? 0) + (burnedOn.get(p.id) ?? 0) || undefined, cut: cutSoFar(p.id) } : p)
  // Document info set before may name what is blacked out now (Gemini review 12): it goes with the redaction, undoably.
  // Only removing technical details stays, because it takes more away.
  const metadata = state.metadata?.removeTechnical ? { fields: {}, removeTechnical: true } : undefined
  const before = { applied: state.redactionApplied, pages: structuredClone(state.pages), sources: [...(state.pageSources ?? [])], overlays: state.overlays.map(cloneOverlay), marks: structuredClone(pending), metadata: structuredClone(state.metadata) }
  const after = { applied: true, pages: state.pages!.map(p => rebuilt.find(r => r.id === p.id) ?? p), sources: [...before.sources, source], overlays: [...state.overlays.filter(stays).map(cloneOverlay), ...newText.map(cloneOverlay)], marks: [], metadata }
  const assign = (s: EditorState, v: typeof before) => {
    s.redactionApplied = v.applied; s.pages = structuredClone(v.pages); s.pageSources = [...v.sources]; s.overlays = v.overlays.map(cloneOverlay); s.redactions = structuredClone(v.marks)
    s.metadata = structuredClone(v.metadata)
  }
  return { label: APPLY_REDACTION, apply: s => assign(s, after), revert: s => assign(s, before) }
}
