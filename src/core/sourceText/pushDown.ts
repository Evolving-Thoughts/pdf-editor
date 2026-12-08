/** „Absätze darunter nachrücken“: which paragraphs below an edited one move
 * down together, and whether the page has room for that. Shared by the inline
 * preview and the worker, so both decide alike; the worker still checks the
 * real PDF afterwards. All boxes are page space, y up. */
import { overlap } from './space'
import type { PageRect } from '../rects'

export interface PushItem { id: string; box: PageRect; clip?: PageRect }
export interface PushInput {
  /** The edited paragraph as it is now in the PDF. */
  block: PageRect
  leading: number
  /** How far the following paragraphs move down (pt). */
  shift: number
  /** Paragraphs that can move as a whole. */
  items: readonly PushItem[]
  /** Everything else on the page: text that is no paragraph, images, graphics, annotations. */
  fixed: readonly PageRect[]
  /** MediaBox and CropBox. */
  limits: readonly PageRect[]
}
export type PushPlan =
  | { ok: true; moved: string[]; shift: number; room: number }
  | { ok: false; reason: string; room: number }

/** Distance kept to content that does not move. */
export const PUSH_GAP = 3
const EPS = 1e-6
const across = (a: PageRect, b: PageRect, gap = 0) => a.left < b.right + gap && a.right + gap > b.left

export function pushPlan(input: PushInput): PushPlan {
  const { block, leading, shift } = input
  const below = input.items
    .filter(i => i.box.top <= block.bottom + EPS && across(i.box, block))
    .sort((a, b) => b.box.top - a.box.top)
  // The following paragraphs: one flow without a large gap (a footer stays).
  // The first one also counts when the grown text would come that close.
  const moved: PushItem[] = []
  let bottom = block.bottom
  for (const item of below) {
    if (bottom - item.box.top > 3 * leading + (moved.length ? 0 : shift)) break
    moved.push(item)
    bottom = Math.min(bottom, item.box.bottom)
  }
  if (!moved.length) return { ok: false, reason: 'Unter dem Absatz folgt kein Absatz, der nachrücken kann.', room: 0 }
  const ids = new Set(moved.map(m => m.id))
  const still = [...input.fixed, ...input.items.filter(i => !ids.has(i.id)).map(i => i.box)]
  const span: PageRect = {
    left: Math.min(block.left, ...moved.map(m => m.box.left)),
    right: Math.max(block.right, ...moved.map(m => m.box.right)),
    bottom, top: block.bottom,
  }
  if (still.some(o => overlap(span, o)))
    return { ok: false, reason: 'Zwischen den folgenden Absätzen liegt etwas, das nicht mitrücken kann (Bild, Linie, Feld oder Text, der kein Absatz ist).', room: 0 }
  let room = Infinity
  for (const { box, clip } of moved) {
    for (const l of [...input.limits, ...(clip ? [clip] : [])]) room = Math.min(room, box.bottom - l.bottom)
    for (const o of still) if (across(o, box, PUSH_GAP) && o.top <= box.bottom + EPS) room = Math.min(room, box.bottom - o.top - PUSH_GAP)
  }
  room = Math.max(0, room)
  if (shift > room + EPS)
    return { ok: false, reason: 'Unten auf der Seite ist nicht genug Platz, um die folgenden Absätze nachrücken zu lassen.', room }
  return { ok: true, moved: moved.map(m => m.id), shift, room }
}

/** The smallest push for `lines` extra lines that `fits`: whole lines first,
 * then up to one more line in half points (descenders may need the distance). */
export function pushShift(lines: number, leading: number, fits: (shift: number) => boolean): number | null {
  for (let extra = 0; extra <= leading + 1e-9; extra += 0.5) {
    const shift = Number((lines * leading + extra).toFixed(3))
    if (fits(shift)) return shift
  }
  return null
}
