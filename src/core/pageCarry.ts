// Carrying objects onto another page (T31.2): one command on the stack (ADR-002), framework-free (ADR-004).
// The group keeps its size and lands where it is dropped; over the edge it is pushed onto the page, larger than the page it shrinks.
import type { Command } from './commands'
import { cloneOverlay, isComment, isImage, isMarker, isShape, isStroke, isTextbox, type EditorState, type Overlay, type StrokePoint, type Textbox } from './model'
import type { Redaction } from './redactions'
import type { Bounds } from './images/geometry'
import { imageBounds } from './images/geometry'
import { strokeBox } from './foil'
import { COMMENT_PIN_SIZE } from './comments'
import { pageRectOf, type PageRect } from './rects'
import { msg, type Msg } from '../i18n'

/** Textmarker lines belong to the text under them and page labels to their page; everything else on the foil can change pages. */
export const canCarry = (overlay: Overlay) => !isMarker(overlay) && !(isTextbox(overlay) && (overlay.label || overlay.labelGroup))

/** Where a textbox's text reaches, estimated from its font size when the view has not measured it. */
function textboxBox(box: Textbox): PageRect {
  const lines = box.text.split('\n')
  const width = Math.max(1, ...lines.map(line => line.length)) * box.fontSize * 0.55
  return { left: box.x, right: box.x + width, top: box.y + box.fontSize * 0.8, bottom: box.y - box.fontSize * (0.25 + 1.2 * (lines.length - 1)) }
}

/** The box an overlay covers on its page. `measured`: boxes the view knows better (a textbox's text). */
export function overlayBox(overlay: Overlay, measured?: ReadonlyMap<string, PageRect>): PageRect {
  const known = measured?.get(overlay.id)
  if (known) return known
  if (isStroke(overlay)) return strokeBox(overlay)
  if (isImage(overlay) || isShape(overlay)) return imageBounds({ ...overlay, lockAspectRatio: false })
  if (isComment(overlay)) return { left: overlay.x, top: overlay.y, right: overlay.x + COMMENT_PIN_SIZE, bottom: overlay.y - COMMENT_PIN_SIZE }
  return textboxBox(overlay as Textbox)
}

const around = (boxes: readonly PageRect[]): PageRect => ({
  left: Math.min(...boxes.map(box => box.left)), bottom: Math.min(...boxes.map(box => box.bottom)),
  right: Math.max(...boxes.map(box => box.right)), top: Math.max(...boxes.map(box => box.top)),
})

/** Where the group goes: its top left corner on the target page, page points with y upwards. Missing: the same place. */
export interface CarryTarget {
  pageId: string
  page: Bounds
  at?: StrokePoint
}

/** The group's box placed on the target page, and how its points get there. */
export function carryPlace(box: PageRect, target: Pick<CarryTarget, 'page' | 'at'>) {
  const width = box.right - box.left, height = box.top - box.bottom
  const scale = Math.min(1, width > 0 ? target.page.width / width : 1, height > 0 ? target.page.height / height : 1)
  const want = target.at ?? { x: box.left, y: box.top }
  const left = Math.min(Math.max(want.x, 0), target.page.width - width * scale)
  const top = Math.max(Math.min(want.y, target.page.height), height * scale)
  const point = (p: StrokePoint): StrokePoint => ({ x: left + (p.x - box.left) * scale, y: top - (box.top - p.y) * scale })
  return { scale, point, placed: { left, top, right: left + width * scale, bottom: top - height * scale } as PageRect }
}

function carryOverlay(overlay: Overlay, to: string, place: ReturnType<typeof carryPlace>): Overlay {
  const { point, scale } = place
  if (isStroke(overlay)) {
    return { ...cloneOverlay(overlay), pageId: to, points: overlay.points.map(point), width: overlay.width * scale,
      ...(overlay.clips ? { clips: overlay.clips.map(polygon => polygon.map(point)) } : {}) } as Overlay
  }
  if (isImage(overlay) || isShape(overlay)) {
    // Around the centre, so a turned one keeps its footprint in the scaled box.
    const centre = point({ x: overlay.x + overlay.width / 2, y: overlay.y + overlay.height / 2 })
    const width = overlay.width * scale, height = overlay.height * scale
    const moved = { ...cloneOverlay(overlay), pageId: to, x: centre.x - width / 2, y: centre.y - height / 2, width, height } as Overlay
    if (isShape(moved) && isShape(overlay) && scale !== 1) moved.strokeWidth = overlay.strokeWidth * scale
    return moved
  }
  if (isComment(overlay)) return { ...cloneOverlay(overlay), pageId: to, ...point(overlay) } as Overlay
  const box = overlay as Textbox
  return { ...cloneOverlay(box), pageId: to, ...point(box), fontSize: box.fontSize * scale }
}

/** The overlays moved onto the target page; null when none of them can go or they already stand there. */
export function carriedOverlays(overlays: readonly Overlay[], ids: readonly string[], target: CarryTarget, measured?: ReadonlyMap<string, PageRect>): Overlay[] | null {
  const wanted = new Set(ids)
  const chosen = overlays.filter(overlay => wanted.has(overlay.id) && canCarry(overlay))
  if (!chosen.length || (chosen.every(overlay => overlay.pageId === target.pageId) && !target.at)) return null
  const place = carryPlace(around(chosen.map(overlay => overlayBox(overlay, measured))), target)
  return chosen.map(overlay => carryOverlay(overlay, target.pageId, place))
}

/** The areas moved onto the target page; null when none of them can go or they already stand there. */
export function carriedMarks(marks: readonly Redaction[], ids: readonly string[], target: CarryTarget): Redaction[] | null {
  const wanted = new Set(ids)
  const chosen = marks.filter(mark => wanted.has(mark.id))
  if (!chosen.length || (chosen.every(mark => mark.pageId === target.pageId) && !target.at)) return null
  const { point, scale } = carryPlace(around(chosen.map(mark => pageRectOf(mark))), target)
  return chosen.map(mark => {
    const corner = point(mark)
    return { ...mark, pageId: target.pageId, x: corner.x, y: corner.y, width: mark.width * scale, height: mark.height * scale }
  })
}

/** The undo name: „Auf Seite 3 verschieben“. */
export const carryLabel = (pageNumber: number): Msg => msg('objects.undo.carry', pageNumber)

/** One step: the overlays change pages and places; undo puts them back where they were, in the same paint order. */
export function carryCommand(state: EditorState, ids: readonly string[], target: CarryTarget, measured?: ReadonlyMap<string, PageRect>): Command | null {
  const after = carriedOverlays(state.overlays, ids, target, measured)
  if (!after) return null
  const byId = new Map(state.overlays.map(overlay => [overlay.id, cloneOverlay(overlay)]))
  const before = after.map(overlay => byId.get(overlay.id)!)
  const patch = (s: EditorState, next: readonly Overlay[]) => {
    const swap = new Map(next.map(overlay => [overlay.id, overlay]))
    s.overlays = s.overlays.map(overlay => swap.has(overlay.id) ? cloneOverlay(swap.get(overlay.id)!) : overlay)
  }
  const pageNumber = (state.pages?.findIndex(page => page.id === target.pageId) ?? -1) + 1
  return { label: carryLabel(pageNumber), apply: s => patch(s, after), revert: s => patch(s, before) }
}

/** The box of the chosen objects on their page: what a drag carries along. Null when nothing of them can go. */
export function carryBox(state: EditorState, ids: readonly string[], layer: 'overlay' | 'redaction', measured?: ReadonlyMap<string, PageRect>): PageRect | null {
  const wanted = new Set(ids)
  const boxes = layer === 'redaction'
    ? (state.redactions ?? []).filter(mark => wanted.has(mark.id)).map(mark => pageRectOf(mark))
    : state.overlays.filter(overlay => wanted.has(overlay.id) && canCarry(overlay)).map(overlay => overlayBox(overlay, measured))
  return boxes.length ? around(boxes) : null
}
