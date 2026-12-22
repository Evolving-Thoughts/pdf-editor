// What lies on the foil over the original: every edit of the document, derived from the
// editing state alone (no second truth). Framework-free (ADR-004).
import { documentComments } from './comments'
import { enteredFieldValue, type NativeFieldValue, type NativeWidget } from './forms'
import { pageSize } from './pages'
import { STAMP_NAME_PREFIX } from './stamps'
import { isComment, isField, isImage, isMarker, isShape, isSignature, isStroke, isTextbox, isWatermark, type EditorState, type ShapeKind, type Stroke, type StrokePoint } from './model'
import type { PageRect } from './rects'
import { msg, say, type Msg, type Text } from '../i18n'

export type FoilKind = 'textbox' | 'symbol' | 'label' | 'field' | 'ink' | 'signature' | 'comment' | 'shape' | 'marker' | 'image' | 'stamp' | 'redaction' | 'retext' | 'draft' | 'watermark'


type FoilTarget =
  | { type: 'overlay'; ids: string[] }
  | { type: 'redaction'; id: string }
  | { type: 'field'; key: string }
  | { type: 'page'; id: string }
  /** A changed paragraph in „Text ändern“ that is not in the PDF yet. */
  | { type: 'draft'; key: string }

/** What the foil needs to know about a native form field: its original value and where it sits (CSS-style top-left, page points). */
export type FoilField = Pick<NativeWidget, 'key' | 'label' | 'kind' | 'value' | 'pageIndex' | 'x' | 'y'> & Pick<NativeWidget, 'options' | 'option'>

export interface FoilItem {
  key: string
  kind: FoilKind
  pageIndex: number
  /** Top-left of the edit in page points (y upwards): where a jump lands. */
  at: StrokePoint
  title: Text
  detail: Text
  target: FoilTarget
  /** Freehand only: the area its strokes cover, in page points (y upwards). */
  bounds?: PageRect
  /** Comments only: the number its pin shows. */
  number?: number
  /** Comments only, when the title shortens the note: the whole note, its lines joined. */
  whole?: Text
  /** Fields only: a box to tick (or a radio button), not a line to write on. */
  checkbox?: true
}

const excerpt = (text: string, length = 40) => {
  const line = text.trim().split('\n')[0]?.trim() ?? ''
  return line.length > length ? `${line.slice(0, length - 1)}…` : line
}
type NamedKey = 'pages.foilTextbox' | 'pages.foilStamp' | 'pages.foilImage'
/** „Textfeld „Max““, or „Textfeld ohne Text“ – never empty quotes. */
const named = (key: NamedKey, text: string, empty: Msg): Msg => excerpt(text) ? msg(key, excerpt(text)) : empty
const onPage = (index: number) => msg('pages.foilPage', index + 1)
const shapeMsg = (kind: ShapeKind) => msg('pages.shape', kind)
/** What a shape is called, on the foil and for screen readers, in the current language. */
export const shapeName = (kind: ShapeKind) => say(shapeMsg(kind))
/** Strokes closer than this (page points) belong to one drawing. */
const INK_GAP = 24

/** A stroke's outline in page points, with half its width around the line. */
export const strokeBox = (stroke: Stroke): PageRect => {
  const xs = stroke.points.map(point => point.x), ys = stroke.points.map(point => point.y), pad = stroke.width / 2
  return { left: Math.min(...xs) - pad, bottom: Math.min(...ys) - pad, right: Math.max(...xs) + pad, top: Math.max(...ys) + pad }
}
const near = (a: PageRect, b: PageRect) =>
  a.left - INK_GAP <= b.right && b.left - INK_GAP <= a.right && a.bottom - INK_GAP <= b.top && b.bottom - INK_GAP <= a.top
const union = (a: PageRect, b: PageRect): PageRect =>
  ({ left: Math.min(a.left, b.left), bottom: Math.min(a.bottom, b.bottom), right: Math.max(a.right, b.right), top: Math.max(a.top, b.top) })

/** Groups one page's strokes into drawings: strokes written close together. A signature comes from the pad, never from the pen (T28.3). */
export function inkGroups(strokes: Stroke[]): { ids: string[]; bounds: PageRect }[] {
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

/** A ticked box stays true or false: the language says it. */
const fieldValue = ({ kind, options }: FoilField, value: NativeFieldValue) => {
  if (typeof value === 'boolean') return value
  if (kind === 'checkbox' && value === '') return false
  const label = (text: string) => options?.find(option => option.value === text)?.label ?? text
  return excerpt(Array.isArray(value) ? value.map(label).join(', ') : label(value))
}
/** A single choice is a text or a list of one, depending on who wrote it. */
const plain = (value: NativeFieldValue) => Array.isArray(value) && value.length < 2 ? value[0] ?? '' : value
const sameValue = (a: NativeFieldValue, b: NativeFieldValue) => JSON.stringify(plain(a)) === JSON.stringify(plain(b))

/** All edits in reading order: by page, then top to bottom, then left to right.
 * `typed`: text being typed into a textbox or comment, by overlay id, that is not in the state yet. */
export function foilItems(state: EditorState, fields: readonly FoilField[] = [], typed: ReadonlyMap<string, string> = new Map()): FoilItem[] {
  const pageOf = new Map((state.pages ?? []).map((page, index) => [page.id, index]))
  const commentNumber = new Map(documentComments(state).map((comment, index) => [comment.id, index + 1]))
  const items: FoilItem[] = []
  const strokes = new Map<number, Stroke[]>(), labels = new Map<string, { ids: string[]; pages: Set<number>; at: StrokePoint; pageIndex: number }>()
  // The watermark is one thing on the foil, however many pages carry it.
  const watermark = { ids: [] as string[], pages: new Set<number>() }
  for (const overlay of state.overlays) {
    const pageIndex = pageOf.get(overlay.pageId)
    if (pageIndex === undefined) continue
    const target: FoilTarget = { type: 'overlay', ids: [overlay.id] }
    if (isComment(overlay)) {
      const note = typed.get(overlay.id) ?? overlay.note, text = excerpt(note), number = commentNumber.get(overlay.id)
      const joined = note.trim().split(/\s+/).join(' ')
      items.push({ key: overlay.id, kind: 'comment', pageIndex, at: { x: overlay.x, y: overlay.y }, target, number,
        title: text ? msg('pages.foilComment', text) : msg('pages.foilCommentEmpty'), detail: msg('pages.foilCommentDetail', number ?? 0, pageIndex + 1),
        ...(text && joined !== text ? { whole: msg('pages.foilComment', joined) } : {}) })
    } else if (isStroke(overlay)) {
      strokes.set(pageIndex, [...strokes.get(pageIndex) ?? [], overlay])
    } else if (isWatermark(overlay)) {
      watermark.ids.push(overlay.id)
      watermark.pages.add(pageIndex)
    } else if (isTextbox(overlay) && overlay.labelGroup) {
      const group = labels.get(overlay.labelGroup) ?? { ids: [], pages: new Set<number>(), at: { x: overlay.x, y: overlay.y + overlay.fontSize }, pageIndex }
      group.ids.push(overlay.id)
      group.pages.add(pageIndex)
      if (pageIndex < group.pageIndex) Object.assign(group, { pageIndex, at: { x: overlay.x, y: overlay.y + overlay.fontSize } })
      labels.set(overlay.labelGroup, group)
    } else if (isTextbox(overlay)) {
      const symbol = overlay.font === 'zapfdingbats', text = typed.get(overlay.id) ?? overlay.text
      items.push({ key: overlay.id, kind: symbol ? 'symbol' : 'textbox', pageIndex, at: { x: overlay.x, y: overlay.y + overlay.fontSize }, target,
        title: symbol ? (excerpt(text) ? msg('pages.foilSymbol', excerpt(text)) : msg('pages.foilSymbolEmpty')) : named('pages.foilTextbox', text, msg('pages.foilTextboxEmpty')), detail: onPage(pageIndex) })
    } else if (isField(overlay)) {
      items.push({ key: overlay.id, kind: 'field', pageIndex, at: { x: overlay.x, y: overlay.y + overlay.height }, target,
        title: msg('pages.foilNewField', overlay.name), detail: onPage(pageIndex), ...(overlay.field === 'checkbox' ? { checkbox: true as const } : {}) })
    } else if (isShape(overlay) || isImage(overlay)) {
      const at = { x: overlay.x, y: overlay.y + overlay.height }, detail = onPage(pageIndex)
      if (isShape(overlay)) items.push({ key: overlay.id, kind: isSignature(overlay) ? 'signature' : isMarker(overlay) ? 'marker' : 'shape', pageIndex, at, target, title: shapeMsg(overlay.shape), detail })
      else if (overlay.name.startsWith(STAMP_NAME_PREFIX))
        items.push({ key: overlay.id, kind: 'stamp', pageIndex, at, target, title: named('pages.foilStamp', overlay.name.slice(STAMP_NAME_PREFIX.length), msg('pages.foilStampEmpty')), detail })
      else items.push({ key: overlay.id, kind: 'image', pageIndex, at, target, title: named('pages.foilImage', overlay.name, msg('pages.foilImageEmpty')), detail })
    }
  }
  for (const mark of state.redactions ?? []) {
    const pageIndex = pageOf.get(mark.pageId)
    if (pageIndex !== undefined) items.push({ key: mark.id, kind: 'redaction', pageIndex, at: { x: mark.x, y: mark.y + mark.height },
      target: { type: 'redaction', id: mark.id }, title: msg('pages.foilRedaction'), detail: onPage(pageIndex) })
  }
  state.pages?.forEach((page, pageIndex) => {
    if (page.revisionOf) items.push({ key: `retext-${page.id}`, kind: 'retext', pageIndex, at: { x: 0, y: pageSize(page).height },
      target: { type: 'page', id: page.id }, title: msg('pages.foilRetext'), detail: onPage(pageIndex) })
  })
  const listed = new Set<string>()
  for (const first of fields) {
    const value = enteredFieldValue(first, state.formValues?.[first.key])
    if (value === undefined || listed.has(first.key)) continue
    // Of several boxes the one that is on stands for the field.
    const field = fields.find(other => other.key === first.key && other.option !== undefined && other.option === value) ?? first
    const page = state.pages?.[field.pageIndex]
    if (!page || sameValue(value, field.value)) continue
    listed.add(field.key)
    const shown = fieldValue(field, value)
    items.push({ key: `field-${field.key}`, kind: 'field', pageIndex: field.pageIndex, at: { x: field.x, y: pageSize(page).height - field.y },
      target: { type: 'field', key: field.key }, title: excerpt(field.label) ? msg('pages.foilField', excerpt(field.label)) : msg('pages.foilFieldEmpty'),
      detail: shown === '' ? onPage(field.pageIndex) : msg('pages.foilFieldDetail', field.pageIndex + 1, shown),
      ...(field.kind === 'checkbox' || field.kind === 'radio' ? { checkbox: true as const } : {}) })
  }
  for (const [pageIndex, page] of strokes)
    for (const group of inkGroups(page))
      items.push({ key: group.ids[0], kind: 'ink', pageIndex, at: { x: group.bounds.left, y: group.bounds.top }, bounds: group.bounds,
        target: { type: 'overlay', ids: group.ids }, title: msg('pages.foilInk'), detail: onPage(pageIndex) })
  for (const [group, { ids, pages, at, pageIndex }] of labels)
    items.push({ key: group, kind: 'label', pageIndex, at, target: { type: 'overlay', ids }, title: msg('pages.foilLabel'),
      detail: pages.size > 1 ? msg('pages.foilLabelPages', pages.size) : onPage(pageIndex) })
  if (watermark.ids.length) {
    const pageIndex = Math.min(...watermark.pages), page = state.pages![pageIndex]
    items.push({ key: 'watermark', kind: 'watermark', pageIndex, at: { x: 0, y: pageSize(page).height / 2 }, target: { type: 'overlay', ids: watermark.ids },
      title: msg('pages.foilWatermark'), detail: watermark.pages.size > 1 ? msg('pages.foilLabelPages', watermark.pages.size) : onPage(pageIndex) })
  }
  return items.sort((a, b) => a.pageIndex - b.pageIndex || b.at.y - a.at.y || a.at.x - b.at.x)
}

/** A paragraph change of „Text ändern“ that is not in the PDF yet: being typed, being checked, or open. */
export function draftFoilItem(draft: { key: string; pageIndex: number; at: StrokePoint; text: string; status: { kind: 'editing' | 'checking' | 'open' } }): FoilItem {
  const titles = { editing: msg('pages.foilDraftEditing'), checking: msg('pages.foilDraftChecking'), open: msg('pages.foilDraftOpen') }
  return {
    key: `draft-${draft.key}`, kind: 'draft', pageIndex: draft.pageIndex, at: draft.at, target: { type: 'draft', key: draft.key },
    title: titles[draft.status.kind],
    // Which paragraph, not why: the reason stands beside the paragraph, once.
    detail: msg('pages.foilDraftDetail', draft.pageIndex + 1, excerpt(draft.text)),
  }
}

/** Open changes of „Text ändern“ are not written into the export: said plainly in the export dialog, in the current language. */
export function openDraftsNote(count: number): string {
  return count ? say(msg('pages.openDrafts', count)) : ''
}

/** The order the summary names the kinds in. */
const SUMMARY = ['field', 'textbox', 'signature', 'ink', 'comment', 'retext', 'symbol', 'shape', 'marker', 'image', 'stamp', 'label', 'watermark', 'redaction'] as const

/** „1 Feld ausgefüllt · 2 Kommentare“ in the current language; empty when nothing lies on the foil. */
export function foilSummary(items: readonly FoilItem[]): string {
  return SUMMARY.flatMap(kind => {
    const count = items.filter(item => item.kind === kind).length
    return count ? [say(msg('pages.foilSummary', kind, count))] : []
  }).join(' · ')
}

/** „1 Bearbeitung“, „4 Bearbeitungen“. */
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
type FoilCategory = 'text' | 'signature' | 'drawing' | 'shape' | 'redaction' | 'comment'
/** The panel's filter: everything, or one category. */
export type FoilFilter = 'all' | FoilCategory

const CATEGORY: Record<FoilKind, FoilCategory> = {
  textbox: 'text', symbol: 'text', label: 'text', field: 'text', retext: 'text', draft: 'text', watermark: 'text',
  signature: 'signature', ink: 'drawing',
  shape: 'shape', marker: 'shape', image: 'shape', stamp: 'shape',
  redaction: 'redaction', comment: 'comment',
}
const CATEGORY_ORDER: readonly FoilCategory[] = ['text', 'signature', 'drawing', 'shape', 'redaction', 'comment']

interface FoilFilterOption { category: FoilCategory; label: string; count: number }

/** The categories on the foil, in a fixed order; none while one category holds everything (a filter would not narrow it).
 * `redacted`: the redacted pages, listed as redactions. */
export function foilFilters(items: readonly FoilItem[], redacted: readonly FoilItem[] = []): FoilFilterOption[] {
  const all = [...items, ...redacted]
  const options = CATEGORY_ORDER.flatMap(category => {
    const count = all.filter(item => CATEGORY[item.kind] === category).length
    return count ? [{ category, label: say(msg('pages.foilCategory', category)), count }] : []
  })
  return options.length > 1 ? options : []
}

/** The filter as shown: one whose last entry went, or that is no longer offered, shows everything again. */
export const shownFilter = (filter: FoilFilter, options: readonly FoilFilterOption[]): FoilFilter =>
  filter !== 'all' && options.some(option => option.category === filter) ? filter : 'all'

export const filterFoil = <T extends Pick<FoilItem, 'kind'>>(items: readonly T[], filter: FoilFilter): readonly T[] =>
  filter === 'all' ? items : items.filter(item => CATEGORY[item.kind] === filter)

/** The entry an edit on the page stands under in the list: by the id of an addition or a pending redaction area. */
export const foilEntryOf = (items: readonly FoilItem[], id: string): FoilItem | undefined =>
  items.find(entry => entry.target.type === 'redaction' ? entry.target.id === id : entry.target.type === 'overlay' && entry.target.ids.includes(id))

/** What a jump from the list chooses on the page: one edit the page can select (a watermark is changed in its dialog only),
 *  or a drawing as a whole, like a press on one of its lines (T27.7); and which focus rule the jump follows. */
export function foilJump(item: FoilItem): { select: string | null; drawing: string[] | null; what: 'ink' | 'comment' | 'other' } {
  const select = item.target.type === 'redaction' ? item.target.id
    : item.target.type === 'overlay' && item.target.ids.length === 1 && item.kind !== 'watermark' ? item.target.ids[0] : null
  const drawing = item.kind === 'ink' && item.target.type === 'overlay' ? item.target.ids : null
  return { select, drawing, what: item.kind === 'ink' ? 'ink' : item.kind === 'comment' ? 'comment' : 'other' }
}

/** What removing the entry takes off the page; null for what the list cannot remove (fields, redacted pages, drafts). */
export const foilRemoves = (item: FoilItem): readonly string[] | null =>
  item.target.type === 'redaction' ? [item.target.id] : item.target.type === 'overlay' ? item.target.ids : null

/** The outlines of the drawings on one page, in page points. */
export const inkBoundsOn = (items: readonly FoilItem[], pageIndex: number): PageRect[] =>
  items.flatMap(item => item.kind === 'ink' && item.pageIndex === pageIndex && item.bounds ? [item.bounds] : [])
