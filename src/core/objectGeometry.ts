// What every kind of page object is in space (T32.2, T33.3): one entry per kind – its box, how it moves while staying on its
// page, how it is carried with a scale onto another page, how a corner resizes it and what a change of its place writes.
// Moving, carrying and arranging groups are written once over these entries. Foil and pending areas alike; framework-free (ADR-004).
import { cloneOverlay, isComment, isField, isImage, isMarker, isShape, isSignature, isStroke, isTextbox, type CommentOverlay, type FieldOverlay, type ImageOverlay, type Overlay, type ShapeOverlay, type Stroke, type StrokePoint, type Textbox } from './model'
import { moveRedaction, resizeRedaction, type Redaction } from './redactions'
import { imageBounds, imageGeometry, moveImage, resizeImage, type Bounds, type Corner } from './images/geometry'
import { moveShape, resizeShape, shapeGeometry } from './shapes'
import { COMMENT_PIN_SIZE, moveComment } from './comments'
import { strokeBox } from './foil'
import { pageRectOf, type PageRect } from './rects'
import { TEXT_LINE_HEIGHT } from './textLayout'
import { bundledLineWidth } from './bundledLineWidth'
import { standardLineWidth } from './standardFonts'

export interface Step { dx: number; dy: number }
export interface Delta extends Step { id: string }

/** The layer an object lies on: the foil, or the pending redaction areas (CONTEXT.md). */
export type ObjectLayer = 'overlay' | 'redaction'
/** Anything that stands on a page: foil or a pending area. */
export type PageThing = Overlay | Redaction

/** Where a group is carried: its box placed on the target page, and how each point gets there (scaled when it is larger). */
interface CarryPlace { scale: number; point(p: StrokePoint): StrokePoint; placed: PageRect }

/** One kind of page object in space. `box`: what it covers on its page (`measured`: as the view drew it); `move`: by a step,
 *  kept on the page; `carry`: onto page `to` by a place; `resize`: by a corner, where the kind has corners; `changes`: what a
 *  change of its place writes (an undo step's before and after); `at`: the point a group's common step is measured from;
 *  `changesPage`: whether it may go to another page. */
interface Kind<T> {
  box(item: T, measured?: PageRect): PageRect
  /** Its area (Fläche, E3): what it covers on its page as drawn, with its turn and a shape's line; a textbox's text
   *  as wide as the export draws it. Null when it covers nothing. The lock in „Text ändern“, page labels and the search ask this. */
  area(item: T): PageRect | null
  move(item: T, step: Step, page: Bounds): T
  carry(item: T, to: string, place: CarryPlace): T
  resize?(item: T, corner: Corner, step: Step, page: Bounds): T
  changes(item: T): Partial<T>
  at(item: T): Step
  changesPage(item: T): boolean
}

const clamp = (value: number, high: number) => Math.max(0, Math.min(high, value))

/** The text can run past the page; its anchor stays on it. */
export function moveTextbox(box: { x: number; y: number }, dx: number, dy: number, page: Bounds) {
  return { x: clamp(box.x + dx, page.width), y: clamp(box.y + dy, page.height) }
}

/** Where a textbox's text reaches, estimated from its font size when the view has not measured it. */
function textboxBox(box: Textbox): PageRect {
  const lines = box.text.split('\n')
  const width = Math.max(1, ...lines.map(line => line.length)) * box.fontSize * 0.55
  return { left: box.x, right: box.x + width, top: box.y + box.fontSize * 0.8, bottom: box.y - box.fontSize * (0.25 + 1.2 * (lines.length - 1)) }
}

const copy = <T extends Overlay>(item: T) => cloneOverlay(item) as T
const anchor = (item: { x: number; y: number }): Step => ({ dx: item.x, dy: item.y })

/** Pictures and shapes carry around their centre, so a turned one keeps its footprint in the scaled box. */
function carryFrame<T extends ImageOverlay | ShapeOverlay>(item: T, to: string, { point, scale }: CarryPlace): T {
  const centre = point({ x: item.x + item.width / 2, y: item.y + item.height / 2 })
  const width = item.width * scale, height = item.height * scale
  return { ...copy(item), pageId: to, x: centre.x - width / 2, y: centre.y - height / 2, width, height }
}

/** Average advance of a character as a share of the font size, generous so a textbox is never thought narrower than it is. */
const CHAR_WIDTH = 0.62, BOLD_CHAR_WIDTH = 0.68
/** How wide a line of a textbox is estimated, where no font is measured. */
export const estimatedLineWidth = (line: string, box: Pick<Textbox, 'fontSize' | 'bold'>) =>
  line.length * box.fontSize * (box.bold ? BOLD_CHAR_WIDTH : CHAR_WIDTH)
const UNKNOWN_WIDTH = 1.2
/** As STAND_IN in fonts.ts, which names the files. */
const STAND_IN: Partial<Record<Textbox['font'], Textbox['font']>> = { helvetica: 'noto-sans', times: 'noto-serif', courier: 'roboto-mono' }
/** How wide a line of a textbox is drawn, as the export writes it. Symbols show in a system font on screen, so for them the wider
 *  of both counts. */
export function textLineWidth(line: string, box: Pick<Textbox, 'font' | 'fontSize' | 'bold' | 'italic'>): number {
  const estimated = estimatedLineWidth(line, box), standIn = STAND_IN[box.font]
  // A standard font takes the letters it lacks from its stand-in, as in the export; those nobody has measured count generously.
  const wide = () => box.fontSize * UNKNOWN_WIDTH, one = (c: string) => (standIn ? bundledLineWidth(c, { ...box, font: standIn }, wide) : null) ?? wide()
  const drawn = standardLineWidth(line, box, one) ?? bundledLineWidth(line, box, one)
  return drawn === null ? estimated : box.font === 'zapfdingbats' ? Math.max(drawn, estimated) : drawn
}

/** A point of a textbox's text, `along` its first line and `below` its baseline, turned with the box around its anchor (page
 *  points, y up). The view turns the box clockwise on screen around the start of its baseline. */
export function textPoint(box: Pick<Textbox, 'x' | 'y' | 'rotation'>, along: number, below: number) {
  const turn = ((box.rotation ?? 0) * Math.PI) / 180, cos = Math.cos(turn), sin = Math.sin(turn)
  return { x: box.x + cos * along - sin * below, y: box.y - sin * along - cos * below }
}

const bounds = (points: readonly { x: number; y: number }[]): PageRect => ({
  left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
  bottom: Math.min(...points.map(p => p.y)), top: Math.max(...points.map(p => p.y)),
})

function textboxArea(box: Textbox): PageRect | null {
  if (!box.text.trim()) return null
  const size = box.fontSize, lines = box.text.split('\n')
  const width = Math.max(...lines.map(line => textLineWidth(line, box)))
  const above = size, below = (lines.length - 1) * size * TEXT_LINE_HEIGHT + size * 0.3
  return bounds([textPoint(box, 0, -above), textPoint(box, width, -above), textPoint(box, width, below), textPoint(box, 0, below)])
}

/** The turned frame's footprint around its centre; a drawn shape's line lies on its edge, half of it outside. A signature's box
 *  holds its lines already (T28.4). */
function frameArea(item: ImageOverlay | ShapeOverlay): PageRect {
  const footprint = imageBounds({ ...item, lockAspectRatio: false })
  const pad = isShape(item) && item.strokeColor && !isSignature(item) ? item.strokeWidth / 2 : 0
  return { left: footprint.left - pad, right: footprint.right + pad, bottom: footprint.bottom - pad, top: footprint.top + pad }
}

const stroke: Kind<Stroke> = {
  box: (item, measured) => measured ?? strokeBox(item),
  area: item => item.points.length ? strokeBox(item) : null,
  /** As far as the outline stays on the page; a line already over the edge does not go further out. Its clips go along. */
  move(item, { dx, dy }, page) {
    if (!item.points.length) return item
    const box = strokeBox(item)
    const along = (want: number, start: number, size: number, room: number) =>
      Math.min(Math.max(want, Math.min(0, -start)), Math.max(0, room - start - size))
    const x = along(dx, box.left, box.right - box.left, page.width), y = along(dy, box.bottom, box.top - box.bottom, page.height)
    const shift = (point: StrokePoint) => ({ x: point.x + x, y: point.y + y })
    return { ...item, points: item.points.map(shift), ...(item.clips ? { clips: item.clips.map(polygon => polygon.map(shift)) } : {}) }
  },
  carry: (item, to, { point, scale }) => ({ ...copy(item), pageId: to, points: item.points.map(point), width: item.width * scale,
    ...(item.clips ? { clips: item.clips.map(polygon => polygon.map(point)) } : {}) }),
  changes: item => ({ points: item.points, ...(item.clips ? { clips: item.clips } : {}) }),
  at(item) { const box = item.points.length ? strokeBox(item) : { left: 0, bottom: 0 }; return { dx: box.left, dy: box.bottom } },
  changesPage: () => true,
}

const image: Kind<ImageOverlay> = {
  box: (item, measured) => measured ?? imageBounds({ ...item, lockAspectRatio: false }),
  area: frameArea,
  move: (item, { dx, dy }, page) => ({ ...item, ...moveImage(imageGeometry(item), dx, dy, page) }),
  carry: carryFrame,
  resize: (item, corner, { dx, dy }, page) => ({ ...item, ...resizeImage(imageGeometry(item), corner, dx, dy, page) }),
  changes: imageGeometry,
  at: anchor,
  changesPage: () => true,
}

const shape: Kind<ShapeOverlay> = {
  box: (item, measured) => measured ?? imageBounds({ ...item, lockAspectRatio: false }),
  area: frameArea,
  move: (item, { dx, dy }, page) => ({ ...item, ...moveShape(shapeGeometry(item), dx, dy, page) }),
  carry(item, to, place) {
    const moved = carryFrame(item, to, place)
    return place.scale === 1 ? moved : { ...moved, strokeWidth: item.strokeWidth * place.scale }
  },
  /** A signature keeps its proportions. */
  resize: (item, corner, { dx, dy }, page) => ({ ...item, ...resizeShape(shapeGeometry(item), corner, dx, dy, page, item.shape === 'signature') }),
  changes: item => shapeGeometry(item) as Partial<ShapeOverlay>,
  at: anchor,
  /** Textmarker lines belong to the text under them. */
  changesPage: item => !isMarker(item),
}

const pinArea = (item: CommentOverlay): PageRect => ({ left: item.x, top: item.y, right: item.x + COMMENT_PIN_SIZE, bottom: item.y - COMMENT_PIN_SIZE })
const comment: Kind<CommentOverlay> = {
  box: (item, measured) => measured ?? pinArea(item),
  area: pinArea,
  move: (item, { dx, dy }, page) => ({ ...item, ...moveComment(item, dx, dy, page) }),
  carry: (item, to, { point }) => ({ ...copy(item), pageId: to, ...point(item) }),
  changes: item => ({ x: item.x, y: item.y }),
  at: anchor,
  changesPage: () => true,
}

const textbox: Kind<Textbox> = {
  box: (item, measured) => measured ?? textboxBox(item),
  area: textboxArea,
  move: (item, { dx, dy }, page) => ({ ...item, ...moveTextbox(item, dx, dy, page) }),
  carry: (item, to, { point, scale }) => ({ ...copy(item), pageId: to, ...point(item), fontSize: item.fontSize * scale }),
  changes: item => ({ x: item.x, y: item.y }),
  at: anchor,
  /** Page labels belong to their page. */
  changesPage: item => !(item.label || item.labelGroup),
}

/** A form field (T39.4) is an upright frame like a picture without a turn; a checkbox stays square when resized. */
const fieldFrame = (item: FieldOverlay) => ({ x: item.x, y: item.y, width: item.width, height: item.height, lockAspectRatio: item.field === 'checkbox', rotation: 0 })
const fieldRect = (item: FieldOverlay): PageRect => ({ left: item.x, right: item.x + item.width, bottom: item.y, top: item.y + item.height })
const fieldPlace = (geometry: { x: number; y: number; width: number; height: number }) => ({ x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height })
const field: Kind<FieldOverlay> = {
  box: (item, measured) => measured ?? fieldRect(item),
  area: fieldRect,
  move: (item, { dx, dy }, page) => ({ ...item, ...fieldPlace(moveImage(fieldFrame(item), dx, dy, page)) }),
  carry(item, to, { point, scale }) {
    const corner = point({ x: item.x, y: item.y + item.height }), width = item.width * scale, height = item.height * scale
    return { ...copy(item), pageId: to, x: corner.x, y: corner.y - height, width, height }
  },
  resize: (item, corner, { dx, dy }, page) => ({ ...item, ...fieldPlace(resizeImage(fieldFrame(item), corner, dx, dy, page)) }),
  changes: item => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
  at: anchor,
  changesPage: () => true,
}

const redaction: Kind<Redaction> = {
  box: (item, measured) => measured ?? pageRectOf(item),
  area: pageRectOf,
  move: (item, { dx, dy }, page) => moveRedaction(item, dx, dy, page),
  carry(item, to, { point, scale }) {
    const corner = point(item)
    return { ...item, pageId: to, x: corner.x, y: corner.y, width: item.width * scale, height: item.height * scale }
  },
  resize: (item, corner, { dx, dy }, page) => resizeRedaction(item, corner, dx, dy, page),
  changes: item => ({ x: item.x, y: item.y, width: item.width, height: item.height }),
  at: anchor,
  /** An area tied to text stays on its page like the Textmarker; one drawn by hand (or of unknown origin) may go (V2). */
  changesPage: item => item.origin !== 'text',
}

/** Every kind, once (T33.3). */
export const KINDS = { stroke, image, shape, comment, textbox, field, redaction }
export type KindName = keyof typeof KINDS

/** The kind of an object: a pending area has neither points, a `kind` nor text, so it is what is left. */
export function kindOf(item: PageThing): KindName {
  const overlay = item as Overlay
  if (isStroke(overlay)) return 'stroke'
  if (isImage(overlay)) return 'image'
  if (isShape(overlay)) return 'shape'
  if (isComment(overlay)) return 'comment'
  if (isTextbox(overlay)) return 'textbox'
  if (isField(overlay)) return 'field'
  return 'redaction'
}

/** The entry of an object's kind, typed for the object. */
const kind = <T extends PageThing>(item: T) => KINDS[kindOf(item)] as unknown as Kind<T>

/** The box it covers on its page; `measured`: boxes the view knows better (a textbox's text). */
export const boxOf = (item: PageThing, measured?: ReadonlyMap<string, PageRect>) => kind(item).box(item, measured?.get(item.id))
/** Its area (E3): what it covers as drawn, with its turn; null when nothing. */
export const areaOf = (item: PageThing): PageRect | null => kind(item).area(item)
/** Moved by a step, kept on its page like a move by hand. */
export const moved = <T extends PageThing>(item: T, step: Step, page: Bounds): T => kind(item).move(item, step, page)
/** By a corner; the same object back for a kind without corners. */
export const resized = <T extends PageThing>(item: T, corner: Corner, step: Step, page: Bounds): T => kind(item).resize?.(item, corner, step, page) ?? item
/** What a change of its place writes. */
export const changesOf = <T extends PageThing>(item: T): Partial<T> => kind(item).changes(item)
/** Whether it may go to another page. */
export const changesPage = (item: PageThing) => kind(item).changesPage(item)

/** The box around several boxes. */
export const around = (boxes: readonly PageRect[]): PageRect => ({
  left: Math.min(...boxes.map(box => box.left)), bottom: Math.min(...boxes.map(box => box.bottom)),
  right: Math.max(...boxes.map(box => box.right)), top: Math.max(...boxes.map(box => box.top)),
})

/** The largest part of the step every one of them can take: the group stops as a whole at the page edge. */
export function groupStep(items: readonly PageThing[], step: Step, page: Bounds): Step {
  const axis = (want: number, went: number[]) => want > 0 ? Math.min(want, ...went) : want < 0 ? Math.max(want, ...went) : 0
  const went = items.map(item => {
    const from = kind(item).at(item), to = kind(item).at(moved(item, step, page))
    return { dx: to.dx - from.dx, dy: to.dy - from.dy }
  })
  return { dx: axis(step.dx, went.map(w => w.dx)), dy: axis(step.dy, went.map(w => w.dy)) }
}

/** Where the group goes: its top left corner on the target page, page points with y upwards. Missing: the same place. */
export interface CarryTarget { pageId: string; page: Bounds; at?: StrokePoint }

/** The group's box placed on the target page, and how its points get there. Over the edge it is pushed onto the page, larger
 *  than the page it shrinks. */
export function carryPlace(box: PageRect, target: Pick<CarryTarget, 'page' | 'at'>): CarryPlace {
  const width = box.right - box.left, height = box.top - box.bottom
  const scale = Math.min(1, width > 0 ? target.page.width / width : 1, height > 0 ? target.page.height / height : 1)
  const want = target.at ?? { x: box.left, y: box.top }
  const left = Math.min(Math.max(want.x, 0), target.page.width - width * scale)
  const top = Math.max(Math.min(want.y, target.page.height), height * scale)
  const point = (p: StrokePoint): StrokePoint => ({ x: left + (p.x - box.left) * scale, y: top - (box.top - p.y) * scale })
  return { scale, point, placed: { left, top, right: left + width * scale, bottom: top - height * scale } }
}

const goers = <T extends PageThing>(items: readonly T[], ids: readonly string[]) => {
  const wanted = new Set(ids)
  return items.filter(item => wanted.has(item.id) && changesPage(item))
}

/** The objects of `ids` that may change pages, carried onto the target page as a group; null when none can go or all of them
 *  already stand there. */
export function carried<T extends PageThing>(items: readonly T[], ids: readonly string[], target: CarryTarget, measured?: ReadonlyMap<string, PageRect>): T[] | null {
  const chosen = goers(items, ids)
  if (!chosen.length || (chosen.every(item => item.pageId === target.pageId) && !target.at)) return null
  const place = carryPlace(around(chosen.map(item => boxOf(item, measured))), target)
  return chosen.map(item => kind(item).carry(item, target.pageId, place))
}

/** The box of the objects of `ids` that may change pages: what a drag carries along. Null when nothing of them can go. */
export function carriedBox(items: readonly PageThing[], ids: readonly string[], measured?: ReadonlyMap<string, PageRect>): PageRect | null {
  const boxes = goers(items, ids).map(item => boxOf(item, measured))
  return boxes.length ? around(boxes) : null
}

export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'bottom'
export type SpreadAxis = 'horizontal' | 'vertical'
type Placed = { id: string; box: PageRect }

/** Distances found for whole units (a drawing by its outline) go to each of their members. */
export const unitDeltas = (deltas: readonly Delta[], units: readonly { key: string; ids: readonly string[] }[]): Delta[] =>
  deltas.flatMap(delta => (units.find(unit => unit.key === delta.id)?.ids ?? [delta.id]).map(id => ({ ...delta, id })))

const nonZero = (deltas: Delta[]) => deltas.filter(delta => Math.abs(delta.dx) > 1e-9 || Math.abs(delta.dy) > 1e-9)

/** Distances that line the boxes up at an edge or the middle of the whole group (page points, y upwards). */
export function alignDeltas(boxes: readonly Placed[], edge: AlignEdge): Delta[] {
  const { left, right, bottom, top } = around(boxes.map(({ box }) => box))
  return nonZero(boxes.map(({ id, box }) => {
    if (edge === 'left') return { id, dx: left - box.left, dy: 0 }
    if (edge === 'right') return { id, dx: right - box.right, dy: 0 }
    if (edge === 'center') return { id, dx: (left + right) / 2 - (box.left + box.right) / 2, dy: 0 }
    if (edge === 'top') return { id, dx: 0, dy: top - box.top }
    return { id, dx: 0, dy: bottom - box.bottom }
  }))
}

/** Equal gaps between neighbours; the two outermost stay. Needs three or more. */
export function distributeDeltas(boxes: readonly Placed[], axis: SpreadAxis): Delta[] {
  if (boxes.length < 3) return []
  const start = (box: PageRect) => axis === 'horizontal' ? box.left : box.bottom
  const size = (box: PageRect) => axis === 'horizontal' ? box.right - box.left : box.top - box.bottom
  const sorted = [...boxes].sort((a, b) => start(a.box) - start(b.box))
  const first = sorted[0].box, last = sorted[sorted.length - 1].box
  const span = start(last) + size(last) - start(first)
  const gap = (span - sorted.reduce((sum, { box }) => sum + size(box), 0)) / (sorted.length - 1)
  let at = start(first)
  const deltas = sorted.map(({ id, box }) => {
    const shift = at - start(box)
    at += size(box) + gap
    return axis === 'horizontal' ? { id, dx: shift, dy: 0 } : { id, dx: 0, dy: shift }
  })
  return nonZero(deltas)
}
