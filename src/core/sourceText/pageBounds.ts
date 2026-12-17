// Where „Text ändern“ works and what the app adds to a page's own limits (T38).
// The worker reads a page in its source user space (y up, unturned, unscaled). The app
// shows the page through a frame: its visible box, its turn and its scale (`DocumentPage`).
import type { EditorState } from '../model'
import type { DocumentPage } from '../pages'
import type { PageRect } from '../rects'
import type { PageBounds } from './mixedPdf'

/** How a page is shown: visible box (source user space), scale, clockwise turn. */
export type PageFrame = Pick<DocumentPage, 'box' | 'unit' | 'rotation'>

const turn = (rotation: number) => ((rotation % 360) + 360) % 360

/** A page point of the shown page (bottom left of what is shown, y up) in source user space; like `exportPdf` and `userBox`. */
export function shownPointToSource(frame: PageFrame, x: number, y: number): { x: number; y: number } {
  const { box } = frame, u = x / frame.unit, v = y / frame.unit
  switch (turn(frame.rotation)) {
    case 90: return { x: box.x + box.width - v, y: box.y + u }
    case 180: return { x: box.x + box.width - u, y: box.y + box.height - v }
    case 270: return { x: box.x + v, y: box.y + box.height - u }
    default: return { x: box.x + u, y: box.y + v }
  }
}
/** The inverse: a source point as a page point of the shown page. */
export function sourcePointToShown(frame: PageFrame, x: number, y: number): { x: number; y: number } {
  const { box } = frame, dx = x - box.x, dy = y - box.y
  const [u, v] = (() => {
    switch (turn(frame.rotation)) {
      case 90: return [dy, box.width - dx]
      case 180: return [box.width - dx, box.height - dy]
      case 270: return [box.height - dy, dx]
      default: return [dx, dy]
    }
  })()
  return { x: u * frame.unit, y: v * frame.unit }
}
const around = (points: readonly { x: number; y: number }[]): PageRect => ({
  left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
  bottom: Math.min(...points.map(p => p.y)), top: Math.max(...points.map(p => p.y)),
})
/** A rectangle of the shown page in source user space. */
export const shownToSource = (frame: PageFrame, r: PageRect): PageRect =>
  around([shownPointToSource(frame, r.left, r.bottom), shownPointToSource(frame, r.right, r.top)])
/** A source rectangle on the shown page. */
export const sourceToShown = (frame: PageFrame, r: PageRect): PageRect =>
  around([sourcePointToShown(frame, r.left, r.bottom), sourcePointToShown(frame, r.right, r.top)])

type Area = { x: number; y: number; width: number; height: number }
/** An area of the page shown in `from` as the same spot of the page shown in `to` (both frames of one source user space). */
export function reframeArea<T extends Area>(area: T, from: PageFrame, to: PageFrame): T {
  const r = sourceToShown(to, shownToSource(from, { left: area.x, right: area.x + area.width, bottom: area.y, top: area.y + area.height }))
  return { ...area, x: r.left, y: r.bottom, width: r.right - r.left, height: r.top - r.bottom }
}

/**
 * What the worker must respect on this page besides the PDF's own boxes: the part the app shows (a crop
 * lives only in the app, not in the source), and the areas of an applied precise redaction. Those are
 * stored in the frame the page had when it was redacted, so they are mapped through that frame.
 */
export function sourceBounds(state: EditorState, pageId: string): PageBounds {
  const page = state.pages?.find(value => value.id === pageId)
  if (!page) return {}
  const { box } = page
  const frame: PageRect = { left: box.x, right: box.x + box.width, bottom: box.y, top: box.y + box.height }
  const redaction = page.redacted && page.redaction?.as === 'precise' ? page.redaction : undefined
  const keepOut = redaction?.areas.map(a => shownToSource(redaction.frame, { left: a.x, right: a.x + a.width, bottom: a.y, top: a.y + a.height })) ?? []
  return keepOut.length ? { frame, keepOut } : { frame }
}
