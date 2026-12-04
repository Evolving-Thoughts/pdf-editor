/** Which paragraphs „Text ändern“ must leave alone because an edit lies on them.
 * Edits sit at fixed places over the text: a paragraph under one may not change,
 * and no other paragraph may grow or move under one. Everything else on the page
 * stays changeable. Boxes are source page space (y up), like the paragraphs. */
import { COMMENT_PIN_SIZE } from '../comments'
import { isComment, isImage, isMarker, isShape, isSignature, isStroke, isTextbox, type EditorState, type Overlay } from '../model'
import { STAMP_NAME_PREFIX } from '../stamps'
import { TEXT_LINE_HEIGHT } from '../textLayout'
import type { BlockLimits } from './inlineLayout'
import { overlap, type Box } from './space'

export type EditAreaKind = 'comment' | 'textbox' | 'symbol' | 'label' | 'ink' | 'signature' | 'shape' | 'marker' | 'image' | 'stamp' | 'redaction'
export interface EditArea { id: string; kind: EditAreaKind; box: Box }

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
/** Edits closer than this (pt) to a paragraph touch it. */
const TOUCH = 1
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
    const pad = isShape(overlay) && overlay.strokeColor ? overlay.strokeWidth / 2 : 0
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
  const toSource = (a: Shown): Box => ({ left: a.x + page.box.x, right: a.x + a.width + page.box.x, bottom: a.y + page.box.y, top: a.y + a.height + page.box.y })
  const areas: EditArea[] = []
  for (const overlay of state.overlays) {
    if (overlay.pageId !== pageId) continue
    const shown = shownArea(overlay)
    if (shown) areas.push({ id: overlay.id, kind: kindOf(overlay), box: toSource(shown) })
  }
  for (const mark of state.redactions ?? [])
    if (mark.pageId === pageId) areas.push({ id: mark.id, kind: 'redaction', box: toSource(mark) })
  return areas
}

export interface ParagraphLock {
  kinds: EditAreaKind[]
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

/** Why the paragraph at `box` is locked; null when nothing lies on it. */
export function paragraphLock(areas: readonly EditArea[], box: Box, subject = 'Diesen Absatz'): ParagraphLock | null {
  const on = areas.filter(area => overlap(area.box, box, TOUCH))
  if (!on.length) return null
  const kinds = [...new Set(on.map(area => area.kind))], count = on.length
  const say = (because: string) => `${subject} kannst du nicht ändern, weil ${because}.`
  const why = kinds.every(kind => kind === 'redaction') ? WHY_REDACTION : WHY_EDITS
  if (kinds.length > 1) return { kinds, tag: `${count} Ergänzungen darauf`, text: say(`${count} Ergänzungen darauf liegen (${listed(kinds.map(kind => NAMES[kind][0]))})`), why }
  const [name, one, many] = NAMES[kinds[0]]
  if (kinds[0] === 'redaction')
    return { kinds, tag: count === 1 ? 'Schwärzung vorgemerkt' : `${count} Schwärzungen vorgemerkt`, text: say(count === 1 ? 'darauf eine Schwärzung vorgemerkt ist' : `darauf ${count} Schwärzungen vorgemerkt sind`), why }
  return count === 1
    ? { kinds, tag: `${name} darauf`, text: say(`${one} darauf liegt`), why }
    : { kinds, tag: `${count} ${many} darauf`, text: say(`${count} ${many} darauf liegen`), why }
}

/** How many of a page's paragraphs (their boxes) are locked. */
export function pageLockSummary(areas: readonly EditArea[], boxes: readonly Box[]): { locked: number; total: number } {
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
export const runBox = (run: AnalysedRun): Box => ({ left: run.x, right: run.x + run.width, bottom: run.baseline - run.fontSize * 0.25, top: run.baseline + run.fontSize * 0.95 })
/** Every changeable place of an analysed page: proved paragraphs (by their line slots) and single fragments. */
export function paragraphBoxes(analysis: { blocks: readonly { id: string; slots: readonly Box[] }[]; runs: readonly AnalysedRun[] }): { id: string; box: Box; fragment: boolean }[] {
  const blocks = analysis.blocks.filter(block => block.slots.length).map(block => ({
    id: block.id, fragment: false,
    box: block.slots.reduce((a, b) => ({ left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), bottom: Math.min(a.bottom, b.bottom), top: Math.max(a.top, b.top) })),
  }))
  const fragments = analysis.runs.filter(run => run.selection && !run.selection.groupId).map(run => ({ id: run.id, fragment: true, box: runBox(run) }))
  return [...blocks, ...fragments]
}
