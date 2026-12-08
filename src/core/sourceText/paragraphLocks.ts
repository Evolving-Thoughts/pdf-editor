/** Which paragraphs „Text ändern“ must leave alone because an edit lies on them.
 * Edits sit at fixed places over the text: a paragraph under one may not change,
 * and no other paragraph may grow or move under one. Everything else on the page
 * stays changeable. Boxes are source page space (y up), like the paragraphs. */
import { replaceOverlays, type Command } from '../commands'
import { COMMENT_PIN_SIZE, commentLabel, documentComments, labelExcerpt } from '../comments'
import { isComment, isImage, isMarker, isShape, isSignature, isStroke, isTextbox, type EditorState, type Overlay } from '../model'
import { STAMP_NAME_PREFIX } from '../stamps'
import { TEXT_LINE_HEIGHT } from '../textLayout'
import type { BlockLimits } from './inlineLayout'
import { overlap } from './space'
import type { PageRect } from '../rects'

export type EditAreaKind = 'comment' | 'textbox' | 'symbol' | 'label' | 'ink' | 'signature' | 'shape' | 'marker' | 'image' | 'stamp' | 'redaction'
/** How an edit is named: alone („Kommentar #2“, for „… zeigen“) and inside a sentence („Kommentar #2 „Bitte prüfen…““, „eine Zeichnung“). */
export interface EditName { short: string; inSentence: string }
export interface EditArea { id: string; kind: EditAreaKind; box: PageRect; name: EditName }

/** Name, with article, plural: as they read in „weil … darauf liegt/liegen“. */
const NAMES: Record<EditAreaKind, [string, string, string]> = {
  comment: ['Kommentar', 'ein Kommentar', 'Kommentare'],
  textbox: ['Textfeld', 'ein Textfeld', 'Textfelder'],
  symbol: ['Symbol', 'ein Symbol', 'Symbole'],
  label: ['Seitenbeschriftung', 'eine Seitenbeschriftung', 'Seitenbeschriftungen'],
  ink: ['Zeichnung', 'eine Zeichnung', 'Zeichnungen'],
  signature: ['Unterschrift', 'eine Unterschrift', 'Unterschriften'],
  shape: ['Form', 'eine Form', 'Formen'],
  marker: ['Markierung', 'eine Markierung', 'Markierungen'],
  image: ['Bild', 'ein Bild', 'Bilder'],
  stamp: ['Stempel', 'ein Stempel', 'Stempel'],
  redaction: ['Schwärzung', 'eine Schwärzung', 'Schwärzungen'],
}
/** Average advance of a character as a share of the font size, generous so a textbox is never thought narrower than it is. */
const CHAR_WIDTH = 0.62, BOLD_CHAR_WIDTH = 0.68
/** Edits closer than this (pt) to a paragraph touch it: a pin moved beside one keeps clear of it. */
const TOUCH = 1
/**
 * An edit covers a paragraph only where it reaches more than this (pt) into it (T28.4). A paragraph's box is its full-font band,
 * higher than its letters: a signature over the line above reached 0.2 pt into the band of the next paragraph and locked it.
 */
const COVER = 2
/** Distance new lines keep to an edit below them, like to other content. */
const GAP = 3

type Shown = { x: number; y: number; width: number; height: number }
const rect = (x: number, y: number, width: number, height: number): Shown => ({ x, y, width, height })
function pointsBox(points: readonly { x: number; y: number }[], pad: number): Shown | null {
  if (!points.length) return null
  const xs = points.map(p => p.x), ys = points.map(p => p.y)
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad
  return rect(x, y, Math.max(...xs) + pad - x, Math.max(...ys) + pad - y)
}

/** Kinds whose own text names them in a sentence, with the definite article. */
const NAMED_BY_TEXT: Partial<Record<EditAreaKind, string>> = { textbox: 'das Textfeld', label: 'die Seitenbeschriftung', image: 'das Bild', stamp: 'der Stempel' }
function nameOf(overlay: Overlay, kind: EditAreaKind, number: number | undefined): EditName {
  const [short, one] = NAMES[kind]
  if (isComment(overlay)) return { short: `Kommentar #${number}`, inSentence: commentLabel(number ?? 0, overlay.note) }
  const own = isTextbox(overlay) ? overlay.text : isImage(overlay) ? (kind === 'stamp' ? overlay.name.slice(STAMP_NAME_PREFIX.length) : overlay.name) : ''
  const start = labelExcerpt(own), article = NAMED_BY_TEXT[kind]
  return { short, inSentence: article && start ? `${article} „${start}“` : one }
}

/** Where an edit lies on the shown page (page points, y up). */
function shownArea(overlay: Overlay): Shown | null {
  if (isComment(overlay)) return rect(overlay.x, overlay.y - COMMENT_PIN_SIZE, COMMENT_PIN_SIZE, COMMENT_PIN_SIZE)
  if (isStroke(overlay)) return pointsBox(overlay.points, overlay.width / 2)
  if (isTextbox(overlay)) {
    const size = overlay.fontSize, lines = overlay.text.split('\n')
    const width = Math.max(1, ...lines.map(line => line.length)) * size * (overlay.bold ? BOLD_CHAR_WIDTH : CHAR_WIDTH)
    const top = size, bottom = (lines.length - 1) * size * TEXT_LINE_HEIGHT + size * 0.3
    if (!overlay.rotation) return rect(overlay.x, overlay.y - bottom, width, top + bottom)
    // Turned text: every place it can reach around its starting point.
    const reach = Math.hypot(width, Math.max(top, bottom))
    return rect(overlay.x - reach, overlay.y - reach, 2 * reach, 2 * reach)
  }
  if (isShape(overlay) || isImage(overlay)) {
    // The turned rectangle's footprint around its centre.
    const turn = (overlay.rotation ?? 0) * Math.PI / 180, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn))
    // A stroke lies on the edge of a drawn shape, half of it outside; a signature's box holds its lines already (T28.4).
    const pad = isShape(overlay) && overlay.strokeColor && !isSignature(overlay) ? overlay.strokeWidth / 2 : 0
    const width = cos * overlay.width + sin * overlay.height + 2 * pad, height = sin * overlay.width + cos * overlay.height + 2 * pad
    return rect(overlay.x + overlay.width / 2 - width / 2, overlay.y + overlay.height / 2 - height / 2, width, height)
  }
  return null
}
function kindOf(overlay: Overlay): EditAreaKind {
  if (isComment(overlay)) return 'comment'
  if (isStroke(overlay)) return 'ink'
  if (isTextbox(overlay)) return overlay.labelGroup ? 'label' : overlay.font === 'zapfdingbats' ? 'symbol' : 'textbox'
  if (isShape(overlay)) return isSignature(overlay) ? 'signature' : isMarker(overlay) ? 'marker' : 'shape'
  return isImage(overlay) && overlay.name.startsWith(STAMP_NAME_PREFIX) ? 'stamp' : 'image'
}

/** Every edit on the page and the pending redactions, in source page space.
 * Pages „Text ändern“ works on are unturned and unscaled: the shown page starts at the corner of its visible box. */
export function editAreas(state: EditorState, pageId: string): EditArea[] {
  const page = state.pages?.find(value => value.id === pageId)
  if (!page) return []
  const toSource = (a: Shown): PageRect => ({ left: a.x + page.box.x, right: a.x + a.width + page.box.x, bottom: a.y + page.box.y, top: a.y + a.height + page.box.y })
  const numbers = new Map(documentComments(state).map((comment, index) => [comment.id, index + 1]))
  const areas: EditArea[] = []
  for (const overlay of state.overlays) {
    if (overlay.pageId !== pageId) continue
    const shown = shownArea(overlay), kind = kindOf(overlay)
    if (shown) areas.push({ id: overlay.id, kind, box: toSource(shown), name: nameOf(overlay, kind, numbers.get(overlay.id)) })
  }
  for (const mark of state.redactions ?? [])
    if (mark.pageId === pageId) areas.push({ id: mark.id, kind: 'redaction', box: toSource(mark), name: { short: NAMES.redaction[0], inSentence: 'eine vorgemerkte Schwärzung' } })
  return areas
}

export interface ParagraphLock {
  kinds: EditAreaKind[]
  /** The edits that lie on it, in reading order of the page's edits. */
  blockers: EditArea[]
  /** A few words at the paragraph: „Kommentar darauf“. */
  tag: string
  /** One sentence: why this paragraph cannot change. */
  text: string
  /** Why that is so, and what frees it. */
  why: string
}

const WHY_EDITS = 'Ergänzungen liegen an festen Stellen über dem Text. Würde sich der Text darunter verschieben, passten sie nicht mehr dazu. Andere Absätze dieser Seite lassen sich ändern; verschiebst oder entfernst du die Ergänzung, auch dieser.'
const WHY_REDACTION = 'Ein vorgemerkter Bereich würde sich mit der Änderung überschneiden. Andere Absätze dieser Seite lassen sich ändern; verwirfst du die Vormerkung, auch dieser.'
const listed = (parts: string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}` : parts[0]

/** The edits, named for a sentence: „Kommentar #2 „…““, „Kommentar #2 „…“ und das Textfeld „…““, or counted beyond two. */
export function editsNamed(areas: readonly EditArea[]): { text: string; many: boolean } {
  if (areas.length <= 2) return { text: listed(areas.map(area => area.name.inSentence)), many: areas.length > 1 }
  const kinds = new Set(areas.map(area => area.kind))
  if (kinds.size > 1) return { text: `${areas.length} Ergänzungen`, many: true }
  const [kind] = kinds
  const numbers = kind === 'comment' ? ` (${listed(areas.map(area => area.name.short.replace('Kommentar ', '')))})` : ''
  return { text: `${areas.length} ${NAMES[kind][2]}${numbers}`, many: true }
}

/** Why the paragraph at `box` is locked; null when nothing covers it. */
export function paragraphLock(areas: readonly EditArea[], box: PageRect, subject = 'Diesen Absatz'): ParagraphLock | null {
  const on = areas.filter(area => overlap(area.box, box, -COVER))
  if (!on.length) return null
  const kinds = [...new Set(on.map(area => area.kind))], count = on.length
  const say = (because: string) => `${subject} kannst du nicht ändern, weil ${because}.`
  const why = kinds.every(kind => kind === 'redaction') ? WHY_REDACTION : WHY_EDITS
  if (kinds.length === 1 && kinds[0] === 'redaction')
    return { kinds, blockers: on, tag: count === 1 ? 'Schwärzung vorgemerkt' : `${count} Schwärzungen vorgemerkt`, text: say(count === 1 ? 'darauf eine Schwärzung vorgemerkt ist' : `darauf ${count} Schwärzungen vorgemerkt sind`), why }
  const named = editsNamed(on), [name, , many] = NAMES[kinds[0]]
  const text = say(`${named.text} darauf ${named.many ? 'liegen' : 'liegt'}`)
  const tag = kinds.length > 1 ? `${count} Ergänzungen darauf` : count > 1 ? `${count} ${many} darauf` : `${kinds[0] === 'comment' ? on[0].name.short : name} darauf`
  return { kinds, blockers: on, tag, text, why }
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
  return { ...limits, room, space: { ...limits.space, others: [...limits.space.others, ...areas.map(area => area.box)] } }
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
  if (!page || !blockers.length || blockers.some(area => area.kind !== 'comment')) return null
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
  return replaceOverlays(before, before.map(overlay => places.has(overlay.id) ? { ...overlay, ...places.get(overlay.id)! } : overlay))
}

/** The edits that on their own keep something from working (`fails` with just that edit), e.g. the paragraphs below from moving down. */
export function pushBlockers(areas: readonly EditArea[], fails: (subset: readonly EditArea[]) => boolean): EditArea[] {
  return areas.filter(area => fails([area]))
}
