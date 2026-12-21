/** Which paragraphs „Text ändern“ must leave alone because an edit lies on them.
 * Edits sit at fixed places over the text: a paragraph under one may not change,
 * and no other paragraph may grow or move under one. Everything else on the page
 * stays changeable. Boxes are source page space (y up), like the paragraphs. */
import { swapOverlays, type Command } from '../commands'
import { COMMENT_PIN_SIZE, documentComments, labelExcerpt } from '../comments'
import { msg, type Msg } from '../../i18n'
import { isComment, isField, isImage, isMarker, isShape, isSignature, isStroke, isTextbox, isWatermark, type EditorState, type Overlay } from '../model'
import { areaOf } from '../objectGeometry'
import { STAMP_NAME_PREFIX } from '../stamps'
import type { BlockLimits } from './inlineLayout'
import { overlap } from './space'
import { shownToSource } from './pageBounds'
import type { PageRect } from '../rects'

export type EditAreaKind = 'comment' | 'field' | 'textbox' | 'symbol' | 'label' | 'ink' | 'signature' | 'shape' | 'marker' | 'image' | 'stamp' | 'redaction'
/** What names an edit: its kind, a comment's number, the start of its own text. The dictionary words it alone („Kommentar #2“, for
 *  „… zeigen“) and inside a sentence („Kommentar #2 „Bitte prüfen…““, „eine Zeichnung“). */
export interface EditName { kind: EditAreaKind; number?: number; excerpt?: string }
export interface EditArea { id: string; kind: EditAreaKind; box: PageRect; name: EditName }

/** Edits closer than this (pt) to a paragraph touch it: a pin moved beside one keeps clear of it. */
const TOUCH = 1
/**
 * An edit covers a paragraph only where it reaches more than this (pt) into it (T28.4). A paragraph's box is its full-font band,
 * higher than its letters: a signature over the line above reached 0.2 pt into the band of the next paragraph and locked it.
 */
const COVER = 2
/** Distance new lines keep to an edit below them, like to other content. */
const GAP = 3
/** The lock's own safety margin (pt, E3): an edit locks a little more than its area, so an estimate a hair too small
 *  (a textbox's text) never lets a paragraph grow under it. */
export const LOCK_MARGIN = 1

function nameOf(overlay: Overlay, kind: EditAreaKind, number: number | undefined): EditName {
  if (isComment(overlay)) return { kind, number: number ?? 0, excerpt: labelExcerpt(overlay.note) || undefined }
  const own = isTextbox(overlay) ? overlay.text : isField(overlay) ? overlay.name : isImage(overlay) ? (kind === 'stamp' ? overlay.name.slice(STAMP_NAME_PREFIX.length) : overlay.name) : ''
  return { kind, excerpt: labelExcerpt(own) || undefined }
}

/** What an edit locks on the shown page (page points, y up): its area and the lock's margin around it. */
export function lockArea(overlay: Overlay): PageRect | null {
  const area = areaOf(overlay)
  return area && { left: area.left - LOCK_MARGIN, right: area.right + LOCK_MARGIN, bottom: area.bottom - LOCK_MARGIN, top: area.top + LOCK_MARGIN }
}
function kindOf(overlay: Overlay): EditAreaKind {
  if (isComment(overlay)) return 'comment'
  if (isStroke(overlay)) return 'ink'
  if (isField(overlay)) return 'field'
  if (isTextbox(overlay)) return overlay.labelGroup ? 'label' : overlay.font === 'zapfdingbats' ? 'symbol' : 'textbox'
  if (isShape(overlay)) return isSignature(overlay) ? 'signature' : isMarker(overlay) ? 'marker' : 'shape'
  return isImage(overlay) && overlay.name.startsWith(STAMP_NAME_PREFIX) ? 'stamp' : 'image'
}

/** Every edit on the page and the pending redactions, in source page space: through the page's visible box, turn and scale. */
export function editAreas(state: EditorState, pageId: string): EditArea[] {
  const page = state.pages?.find(value => value.id === pageId)
  if (!page) return []
  const toSource = (a: PageRect): PageRect => shownToSource(page, a)
  const numbers = new Map(documentComments(state).map((comment, index) => [comment.id, index + 1]))
  const areas: EditArea[] = []
  for (const overlay of state.overlays) {
    // A watermark lies over everything and stays where it is when text changes under it: it locks nothing (T39.8).
    if (overlay.pageId !== pageId || isWatermark(overlay)) continue
    const shown = lockArea(overlay), kind = kindOf(overlay)
    if (shown) areas.push({ id: overlay.id, kind, box: toSource(shown), name: nameOf(overlay, kind, numbers.get(overlay.id)) })
  }
  for (const mark of state.redactions ?? [])
    if (mark.pageId === pageId) areas.push({ id: mark.id, kind: 'redaction', box: toSource(areaOf(mark)!), name: { kind: 'redaction' } })
  return areas
}

export interface ParagraphLock {
  kinds: EditAreaKind[]
  /** The edits that lie on it, in reading order of the page's edits. */
  blockers: EditArea[]
  /** A few words at the paragraph: „Kommentar darauf“. */
  tag: Msg
  /** One sentence: why this paragraph cannot change. */
  text: Msg
  /** Why that is so, and what frees it. */
  why: Msg
}

/** The edits, named for a sentence: „Kommentar #2 „…““, „Kommentar #2 „…“ und das Textfeld „…““, or counted beyond two. */
export function editsNamed(areas: readonly EditArea[]): { text: Msg; many: boolean } {
  return { text: msg('sourceText.editsNamed', areas.map(area => area.name)), many: areas.length > 1 }
}
/** An edit alone: „Kommentar #2“, „Unterschrift“. */
export const editName = (area: EditArea): Msg => msg('sourceText.editName', area.name)

/** Why the paragraph at `box` (a single text fragment: `fragment`) is locked; null when nothing covers it. */
export function paragraphLock(areas: readonly EditArea[], box: PageRect, fragment = false): ParagraphLock | null {
  // The tolerance counts from the edit's area, not from the lock's margin around it.
  const on = areas.filter(area => overlap(area.box, box, -(COVER + (area.kind === 'redaction' ? 0 : LOCK_MARGIN))))
  if (!on.length) return null
  const kinds = [...new Set(on.map(area => area.kind))], names = on.map(area => area.name)
  const why = kinds.every(kind => kind === 'redaction') ? msg('sourceText.lockWhy.redaction') : msg('sourceText.lockWhy.edits')
  return { kinds, blockers: on, tag: msg('sourceText.lockTag', names), text: msg('sourceText.lock', fragment, names), why }
}

/** How many of a page's paragraphs (their boxes) are locked. */
export function pageLockSummary(areas: readonly EditArea[], boxes: readonly PageRect[]): { locked: number; total: number } {
  return { locked: areas.length ? boxes.filter(box => paragraphLock(areas, box)).length : 0, total: boxes.length }
}

/** The free-space rules of a paragraph with the page's edits as obstacles: new
 * lines stop before them, and the room below counts only the lines above the first one. */
export function limitsWithEdits(limits: BlockLimits, block: { lastBaseline: number; leading: number; left: number; right: number }, areas: readonly EditArea[]): BlockLimits {
  if (!areas.length) return limits
  let room = limits.room
  const lowest = block.lastBaseline + limits.space.bandBottom
  for (const { box } of areas) {
    if (box.left >= block.right || box.right <= block.left || box.top > lowest) continue
    room = Math.min(room, Math.max(0, Math.floor((lowest - box.top - GAP) / block.leading)))
  }
  return { ...limits, room, space: { ...limits.space, edits: [...(limits.space.edits ?? []), ...areas.map(({ box, name }) => ({ box, name }))] } }
}

interface AnalysedRun { id: string; x: number; baseline: number; width: number; fontSize: number; selection?: { groupId?: string } }
/** The box of a single text fragment, like its outline in „Text ändern“. */
export const runBox = (run: AnalysedRun): PageRect => ({ left: run.x, right: run.x + run.width, bottom: run.baseline - run.fontSize * 0.25, top: run.baseline + run.fontSize * 0.95 })
/** Every changeable place of an analysed page: proved paragraphs (by their line slots) and single fragments. */
export function paragraphBoxes(analysis: { blocks: readonly { id: string; slots: readonly PageRect[] }[]; runs: readonly AnalysedRun[] }): { id: string; box: PageRect; fragment: boolean }[] {
  const blocks = analysis.blocks.filter(block => block.slots.length).map(block => ({
    id: block.id, fragment: false,
    box: block.slots.reduce((a, b) => ({ left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), bottom: Math.min(a.bottom, b.bottom), top: Math.max(a.top, b.top) })),
  }))
  const fragments = analysis.runs.filter(run => run.selection && !run.selection.groupId).map(run => ({ id: run.id, fragment: true, box: runBox(run) }))
  return [...blocks, ...fragments]
}

/** Distance a moved pin keeps to the paragraph it frees. */
const BESIDE_GAP = 6, BESIDE_STEP = 2

/** Where a pin (top-left corner, source space) fits beside the paragraph: right of it, else left of it,
 * as high as possible along the paragraph, inside the page and clear of every obstacle. */
export function besideParagraph(box: PageRect, page: PageRect, obstacles: readonly PageRect[], size = COMMENT_PIN_SIZE): { left: number; top: number } | null {
  for (const left of [box.right + BESIDE_GAP, box.left - BESIDE_GAP - size]) {
    if (left < page.left || left + size > page.right) continue
    for (let top = Math.min(box.top, page.top); top >= Math.max(box.bottom, page.bottom + size); top -= BESIDE_STEP) {
      const pin: PageRect = { left, right: left + size, bottom: top - size, top }
      if (!overlap(pin, box, TOUCH) && !obstacles.some(other => overlap(other, pin, TOUCH))) return { left, top }
    }
  }
  return null
}

/** One command that moves the comments lying on a paragraph beside it, so the paragraph can change.
 * Null when one of them is no comment or finds no free place (`obstacles`: text and graphics of the page). */
export function freeByMoving(state: EditorState, pageId: string, blockers: readonly EditArea[], box: PageRect, obstacles: readonly PageRect[]): Command | null {
  const page = state.pages?.find(value => value.id === pageId)
  // Pins keep their size on screen; on a turned or scaled page they are moved by hand.
  if (!page || page.rotation % 360 !== 0 || page.unit !== 1 || !blockers.length || blockers.some(area => area.kind !== 'comment')) return null
  const ids = new Set(blockers.map(area => area.id))
  const taken = [...obstacles, ...editAreas(state, pageId).filter(area => !ids.has(area.id)).map(area => area.box)]
  const bounds: PageRect = { left: page.box.x, right: page.box.x + page.box.width, bottom: page.box.y, top: page.box.y + page.box.height }
  const places = new Map<string, { x: number; y: number }>()
  for (const area of blockers) {
    const at = besideParagraph(box, bounds, taken)
    if (!at) return null
    places.set(area.id, { x: at.left - page.box.x, y: at.top - page.box.y })
    taken.push({ left: at.left, right: at.left + COMMENT_PIN_SIZE, bottom: at.top - COMMENT_PIN_SIZE, top: at.top })
  }
  const before = state.overlays
  return swapOverlays(msg('objects.undo.moveAside'), before, before.map(overlay => places.has(overlay.id) ? { ...overlay, ...places.get(overlay.id)! } : overlay))
}

/** The edits that on their own keep something from working (`fails` with just that edit), e.g. the paragraphs below from moving down. */
export function pushBlockers(areas: readonly EditArea[], fails: (subset: readonly EditArea[]) => boolean): EditArea[] {
  return areas.filter(area => fails([area]))
}
