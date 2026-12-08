// What lies on the foil over the original: every edit of the document, derived from the
// editing state alone (no second truth). Framework-free (ADR-004).
import { documentComments } from './comments'
import type { NativeFieldValue, NativeWidget } from './forms'
import { pageSize } from './pages'
import { STAMP_NAME_PREFIX } from './stamps'
import { isComment, isImage, isMarker, isShape, isSignature, isStroke, isTextbox, type EditorState, type ShapeKind, type Stroke, type StrokePoint } from './model'

export type FoilKind = 'textbox' | 'symbol' | 'label' | 'field' | 'ink' | 'signature' | 'comment' | 'shape' | 'marker' | 'image' | 'stamp' | 'redaction' | 'retext' | 'draft'

export interface Box { x: number; y: number; width: number; height: number }

export type FoilTarget =
  | { type: 'overlay'; ids: string[] }
  | { type: 'redaction'; id: string }
  | { type: 'field'; key: string }
  | { type: 'page'; id: string }
  /** A changed paragraph in „Text ändern“ that is not in the PDF yet. */
  | { type: 'draft'; key: string }

/** What the foil needs to know about a native form field: its original value and where it sits (CSS-style top-left, page points). */
export type FoilField = Pick<NativeWidget, 'key' | 'label' | 'kind' | 'value' | 'pageIndex' | 'x' | 'y'>

export interface FoilItem {
  key: string
  kind: FoilKind
  pageIndex: number
  /** Top-left of the edit in page points (y upwards): where a jump lands. */
  at: StrokePoint
  title: string
  detail: string
  target: FoilTarget
  /** Freehand only: the area its strokes cover, in page points (y upwards). */
  bounds?: Box
  /** Comments only: the number its pin shows. */
  number?: number
  /** Comments only, when the title shortens the note: the whole note, its lines joined. */
  whole?: string
}

const excerpt = (text: string, length = 40) => {
  const line = text.trim().split('\n')[0]?.trim() ?? ''
  return line.length > length ? `${line.slice(0, length - 1)}…` : line
}
const quoted = (text: string) => `„${excerpt(text)}“`
/** „Textfeld „Max““, or „Textfeld ohne Text“ – never empty quotes. */
const named = (kind: string, text: string, empty = kind) => excerpt(text) ? `${kind} ${quoted(text)}` : empty
const onPage = (index: number) => `Seite ${index + 1}`
const SHAPE_NAMES: Record<ShapeKind, string> = { rect: 'Rechteck', ellipse: 'Ellipse', line: 'Linie', arrow: 'Pfeil', marker: 'Markierung', signature: 'Unterschrift' }
/** What a shape is called, on the foil and for screen readers. */
export const shapeName = (kind: ShapeKind) => SHAPE_NAMES[kind]
/** Strokes closer than this (page points) belong to one drawing. */
const INK_GAP = 24

/** A stroke's outline in page points, with half its width around the line. */
export const strokeBox = (stroke: Stroke): Box => {
  const xs = stroke.points.map(point => point.x), ys = stroke.points.map(point => point.y), pad = stroke.width / 2
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad
  return { x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y }
}
const near = (a: Box, b: Box) => a.x - INK_GAP <= b.x + b.width && b.x - INK_GAP <= a.x + a.width && a.y - INK_GAP <= b.y + b.height && b.y - INK_GAP <= a.y + a.height
const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
}

/** Groups one page's strokes into drawings: strokes written close together. A signature comes from the pad, never from the pen (T28.3). */
export function inkGroups(strokes: Stroke[]): { ids: string[]; bounds: Box }[] {
  const groups = strokes.filter(stroke => stroke.points.length).map(stroke => ({ ids: [stroke.id], bounds: strokeBox(stroke) }))
  for (let merged = true; merged;) {
    merged = false
    for (let i = 0; i < groups.length && !merged; i++)
      for (let j = i + 1; j < groups.length && !merged; j++)
        if (near(groups[i].bounds, groups[j].bounds)) {
          groups[i] = { ids: [...groups[i].ids, ...groups[j].ids], bounds: union(groups[i].bounds, groups[j].bounds) }
          groups.splice(j, 1)
          merged = true
        }
  }
  return groups
}

const fieldValue = (value: NativeFieldValue) =>
  typeof value === 'boolean' ? (value ? 'angekreuzt' : 'nicht angekreuzt') : excerpt(Array.isArray(value) ? value.join(', ') : value)
const sameValue = (a: NativeFieldValue, b: NativeFieldValue) => JSON.stringify(a) === JSON.stringify(b)

/** All edits in reading order: by page, then top to bottom, then left to right.
 * `typed`: text being typed into a textbox or comment, by overlay id, that is not in the state yet. */
export function foilItems(state: EditorState, fields: readonly FoilField[] = [], typed: ReadonlyMap<string, string> = new Map()): FoilItem[] {
  const pageOf = new Map((state.pages ?? []).map((page, index) => [page.id, index]))
  const commentNumber = new Map(documentComments(state).map((comment, index) => [comment.id, index + 1]))
  const items: FoilItem[] = []
  const strokes = new Map<number, Stroke[]>(), labels = new Map<string, { ids: string[]; pages: Set<number>; at: StrokePoint; pageIndex: number }>()
  for (const overlay of state.overlays) {
    const pageIndex = pageOf.get(overlay.pageId)
    if (pageIndex === undefined) continue
    const target: FoilTarget = { type: 'overlay', ids: [overlay.id] }
    if (isComment(overlay)) {
      const note = typed.get(overlay.id) ?? overlay.note, text = excerpt(note), number = commentNumber.get(overlay.id)
      const joined = note.trim().split(/\s+/).join(' ')
      items.push({ key: overlay.id, kind: 'comment', pageIndex, at: { x: overlay.x, y: overlay.y }, target, number,
        title: text ? `Kommentar ${quoted(text)}` : 'Kommentar ohne Text', detail: `#${number} · ${onPage(pageIndex)}`,
        ...(text && joined !== text ? { whole: `Kommentar „${joined}“` } : {}) })
    } else if (isStroke(overlay)) {
      strokes.set(pageIndex, [...strokes.get(pageIndex) ?? [], overlay])
    } else if (isTextbox(overlay) && overlay.labelGroup) {
      const group = labels.get(overlay.labelGroup) ?? { ids: [], pages: new Set<number>(), at: { x: overlay.x, y: overlay.y + overlay.fontSize }, pageIndex }
      group.ids.push(overlay.id)
      group.pages.add(pageIndex)
      if (pageIndex < group.pageIndex) Object.assign(group, { pageIndex, at: { x: overlay.x, y: overlay.y + overlay.fontSize } })
      labels.set(overlay.labelGroup, group)
    } else if (isTextbox(overlay)) {
      const symbol = overlay.font === 'zapfdingbats', text = typed.get(overlay.id) ?? overlay.text
      items.push({ key: overlay.id, kind: symbol ? 'symbol' : 'textbox', pageIndex, at: { x: overlay.x, y: overlay.y + overlay.fontSize }, target,
        title: symbol ? (excerpt(text) ? `Symbol ${excerpt(text)}` : 'Symbol') : named('Textfeld', text, 'Textfeld ohne Text'), detail: onPage(pageIndex) })
    } else if (isShape(overlay) || isImage(overlay)) {
      const at = { x: overlay.x, y: overlay.y + overlay.height }, detail = onPage(pageIndex)
      if (isShape(overlay)) items.push({ key: overlay.id, kind: isSignature(overlay) ? 'signature' : isMarker(overlay) ? 'marker' : 'shape', pageIndex, at, target, title: shapeName(overlay.shape), detail })
      else if (overlay.name.startsWith(STAMP_NAME_PREFIX))
        items.push({ key: overlay.id, kind: 'stamp', pageIndex, at, target, title: named('Stempel', overlay.name.slice(STAMP_NAME_PREFIX.length)), detail })
      else items.push({ key: overlay.id, kind: 'image', pageIndex, at, target, title: named('Bild', overlay.name), detail })
    }
  }
  for (const mark of state.redactions ?? []) {
    const pageIndex = pageOf.get(mark.pageId)
    if (pageIndex !== undefined) items.push({ key: mark.id, kind: 'redaction', pageIndex, at: { x: mark.x, y: mark.y + mark.height },
      target: { type: 'redaction', id: mark.id }, title: 'Schwärzung vorgemerkt', detail: onPage(pageIndex) })
  }
  state.pages?.forEach((page, pageIndex) => {
    if (page.revisionOf) items.push({ key: `retext-${page.id}`, kind: 'retext', pageIndex, at: { x: 0, y: pageSize(page).height },
      target: { type: 'page', id: page.id }, title: 'Originaltext geändert', detail: onPage(pageIndex) })
  })
  const listed = new Set<string>()
  for (const field of fields) {
    const page = state.pages?.[field.pageIndex], value = state.formValues?.[field.key]
    if (!page || value === undefined || listed.has(field.key) || sameValue(value, field.value)) continue
    listed.add(field.key)
    const shown = fieldValue(value)
    items.push({ key: `field-${field.key}`, kind: 'field', pageIndex: field.pageIndex, at: { x: field.x, y: pageSize(page).height - field.y },
      target: { type: 'field', key: field.key }, title: excerpt(field.label) ? `${quoted(field.label)} ausgefüllt` : 'Feld ausgefüllt', detail: shown ? `${onPage(field.pageIndex)} · ${shown}` : onPage(field.pageIndex) })
  }
  for (const [pageIndex, page] of strokes)
    for (const group of inkGroups(page))
      items.push({ key: group.ids[0], kind: 'ink', pageIndex, at: { x: group.bounds.x, y: group.bounds.y + group.bounds.height }, bounds: group.bounds,
        target: { type: 'overlay', ids: group.ids }, title: 'Zeichnung', detail: onPage(pageIndex) })
  for (const [group, { ids, pages, at, pageIndex }] of labels)
    items.push({ key: group, kind: 'label', pageIndex, at, target: { type: 'overlay', ids }, title: 'Seitenzahlen, Kopf- und Fußzeile',
      detail: pages.size > 1 ? `Auf ${pages.size} Seiten` : onPage(pageIndex) })
  return items.sort((a, b) => a.pageIndex - b.pageIndex || b.at.y - a.at.y || a.at.x - b.at.x)
}

/** A paragraph change of „Text ändern“ that is not in the PDF yet: being typed, being checked, or open. */
export function draftFoilItem(draft: { key: string; pageIndex: number; at: StrokePoint; text: string; status: { kind: 'editing' | 'checking' | 'open' } }): FoilItem {
  const titles = { editing: 'Originaltext · wird geändert', checking: 'Originaltext · wird geprüft', open: 'Originaltext · offen' }
  return {
    key: `draft-${draft.key}`, kind: 'draft', pageIndex: draft.pageIndex, at: draft.at, target: { type: 'draft', key: draft.key },
    title: titles[draft.status.kind],
    // Which paragraph, not why: the reason stands beside the paragraph, once.
    detail: `${onPage(draft.pageIndex)} · ${quoted(draft.text)}`,
  }
}

/** Open changes of „Text ändern“ are not written into the export: said plainly in the export dialog. */
export function openDraftsNote(count: number): string {
  if (!count) return ''
  return count === 1
    ? '1 offene Änderung aus „Text ändern“ ist noch nicht in der PDF und kommt nicht in den Export.'
    : `${count} offene Änderungen aus „Text ändern“ sind noch nicht in der PDF und kommen nicht in den Export.`
}

/** Singular and plural, in the order the summary names them. */
const SUMMARY: [FoilKind, string, string][] = [
  ['field', 'Feld ausgefüllt', 'Felder ausgefüllt'],
  ['textbox', 'Textfeld', 'Textfelder'],
  ['signature', 'Unterschrift', 'Unterschriften'],
  ['ink', 'Zeichnung', 'Zeichnungen'],
  ['comment', 'Kommentar', 'Kommentare'],
  ['retext', 'Originaltext geändert', 'Originaltexte geändert'],
  ['symbol', 'Symbol', 'Symbole'],
  ['shape', 'Form', 'Formen'],
  ['marker', 'Markierung', 'Markierungen'],
  ['image', 'Bild', 'Bilder'],
  ['stamp', 'Stempel', 'Stempel'],
  ['label', 'Seitenbeschriftung', 'Seitenbeschriftungen'],
  ['redaction', 'Schwärzung vorgemerkt', 'Schwärzungen vorgemerkt'],
]

/** „1 Feld ausgefüllt · 2 Kommentare“; empty when nothing lies on the foil. */
export function foilSummary(items: readonly FoilItem[]): string {
  return SUMMARY.flatMap(([kind, one, many]) => {
    const count = items.filter(item => item.kind === kind).length
    return count ? [`${count} ${count === 1 ? one : many}`] : []
  }).join(' · ')
}

/** „1 Bearbeitung“, „4 Bearbeitungen“. */
export const editCount = (count: number) => (count === 1 ? '1 Bearbeitung' : `${count} Bearbeitungen`)

/** Marks closer than this share one mark in the rail (part of the page's height). */
const RAIL_APART = 0.03
/** How far down its page each edit lies (0 top, 1 bottom), by page index: the rail marks the places (T25.3). */
export function editHeights(items: readonly Pick<FoilItem, 'pageIndex' | 'at'>[], pageHeights: readonly number[]): Map<number, number[]> {
  const heights = new Map<number, number[]>()
  for (const item of items) {
    const height = pageHeights[item.pageIndex]
    if (!height) continue
    heights.set(item.pageIndex, [...heights.get(item.pageIndex) ?? [], Math.min(1, Math.max(0, 1 - item.at.y / height))])
  }
  for (const [index, list] of heights) {
    const marks: number[] = []
    for (const value of list.sort((a, b) => a - b)) if (!marks.length || value - marks.at(-1)! >= RAIL_APART) marks.push(value)
    heights.set(index, marks.map(value => Math.round(value * 1000) / 1000))
  }
  return heights
}

/** What the panel can be narrowed to (T26.14): the kinds of edit people look for, not the fourteen kinds of the foil. */
export type FoilCategory = 'text' | 'signature' | 'drawing' | 'shape' | 'redaction' | 'comment'
/** The panel's filter: everything, or one category. */
export type FoilFilter = 'all' | FoilCategory

const CATEGORY: Record<FoilKind, FoilCategory> = {
  textbox: 'text', symbol: 'text', label: 'text', field: 'text', retext: 'text', draft: 'text',
  signature: 'signature', ink: 'drawing',
  shape: 'shape', marker: 'shape', image: 'shape', stamp: 'shape',
  redaction: 'redaction', comment: 'comment',
}
const CATEGORY_LABELS: [FoilCategory, string][] = [['text', 'Text'], ['signature', 'Unterschrift'], ['drawing', 'Zeichnung'], ['shape', 'Form'], ['redaction', 'Schwärzung'], ['comment', 'Kommentar']]

export interface FoilFilterOption { category: FoilCategory; label: string; count: number }

/** The categories on the foil, in a fixed order; none while one category holds everything (a filter would not narrow it).
 * `redacted`: the redacted pages, listed as redactions. */
export function foilFilters(items: readonly FoilItem[], redacted: readonly FoilItem[] = []): FoilFilterOption[] {
  const all = [...items, ...redacted]
  const options = CATEGORY_LABELS.flatMap(([category, label]) => {
    const count = all.filter(item => CATEGORY[item.kind] === category).length
    return count ? [{ category, label, count }] : []
  })
  return options.length > 1 ? options : []
}

/** The filter as shown: one whose last entry went, or that is no longer offered, shows everything again. */
export const shownFilter = (filter: FoilFilter, options: readonly FoilFilterOption[]): FoilFilter =>
  filter !== 'all' && options.some(option => option.category === filter) ? filter : 'all'

export const filterFoil = <T extends Pick<FoilItem, 'kind'>>(items: readonly T[], filter: FoilFilter): readonly T[] =>
  filter === 'all' ? items : items.filter(item => CATEGORY[item.kind] === filter)
