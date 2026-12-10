// Where comment pins stand (T26.6): never on another pin, „Neuer Kommentar daneben“ right below with a gap, and on the page
// beside the words they point at where there is room. Framework-free (ADR-004).
import type { PageTextRect } from './rects'
import type { Bounds } from './images/geometry'
import type { StrokePoint } from './model'
import { COMMENT_PIN_SIZE, placeComment } from './comments'


/** Two pins keep at least this far apart, in page points. */
export const PIN_GAP = 2
/** „Neuer Kommentar daneben“ sets the new pin this far right of and below the comment. */
const BESIDE_GAP = 6
/** Near its word a pin looks this many pin sizes around its point; only where nothing there is free does it go further (T27.2). */
const MAX_SHIFT = 6
/** How far under its line a pin beside the line has its middle, in page points. */
const LEADER_DROP = 1.5
/** The smallest pin as seen, in screen pixels (`.comment-pin` min-width; on touch 20). */
const PIN_MIN = 16, PIN_MIN_TOUCH = 20

/** The invisible target around a pin, in screen pixels (WCAG 2.5.8; on touch 44). */
const TARGET = 24, TARGET_TOUCH = 44

/** The pin's edge as seen, in screen pixels. */
export const pinPixels = (zoom: number, touch: boolean) => Math.max(COMMENT_PIN_SIZE * zoom, touch ? PIN_MIN_TOUCH : PIN_MIN)
/** How far apart two drawn pins stand, in page points: at least as far as a pin's target reaches past it, so a press on a
 * pin never lands in its neighbour's target. */
export const pinSpacing = (zoom: number, touch: boolean) =>
  Math.max(PIN_GAP, Math.max(0, (touch ? TARGET_TOUCH : TARGET) - pinPixels(zoom, touch)) / 2 / zoom)

/** A pin's top-left corner in page points, origin at the top left. */
interface Spot { left: number; top: number }

/** Where a pin is drawn: at its comment point, beside the words it points at, or apart from a pin it would lie on (older
 * drafts, or a pin that looks bigger when zoomed out or on touch). The comment point stays in each case. */
export type PinSpot =
  | { kind: 'anchor'; left: number; top: number }
  | { kind: 'beside-text'; left: number; top: number }
  | { kind: 'apart'; left: number; top: number }

const boxAt = (spot: Spot, size: number): PageTextRect => ({ left: spot.left, top: spot.top, right: spot.left + size, bottom: spot.top + size })
const touches = (a: PageTextRect, b: PageTextRect, gap: number) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap
const onArea = (spot: Spot, size: number, area: { width: number; height: number }) =>
  spot.left >= 0 && spot.top >= 0 && spot.left + size <= area.width && spot.top + size <= area.height

/** The candidate nearest to `want` that is on the area and keeps the gap to every obstacle; ties go to the earlier one. */
function nearest(want: Spot, candidates: readonly Spot[], size: number, obstacles: readonly PageTextRect[], area: { width: number; height: number }, gap: number): Spot | null {
  let best: Spot | null = null, distance = Infinity
  for (const spot of candidates) {
    const away = Math.hypot(spot.left - want.left, spot.top - want.top)
    if (away >= distance || !onArea(spot, size, area)) continue
    const box = boxAt(spot, size)
    if (obstacles.some(obstacle => touches(box, obstacle, gap))) continue
    best = spot
    distance = away
  }
  return best
}

/** Places right, left, below and above each pin, against the page edges: one of them is the smallest way out. */
function aroundPins(want: Spot, pins: readonly PageTextRect[], size: number, area: { width: number; height: number }, gap = PIN_GAP): Spot[] {
  const xs = [want.left, ...pins.flatMap(pin => [pin.right + gap, pin.left - size - gap]), 0, area.width - size]
  const ys = [want.top, ...pins.flatMap(pin => [pin.bottom + gap, pin.top - size - gap]), 0, area.height - size]
  return ys.flatMap(top => xs.map(left => ({ left, top })))
}

const toSpot = (point: StrokePoint, page: Bounds): Spot => ({ left: point.x, top: page.height - point.y })
const toPoint = (spot: Spot, page: Bounds): StrokePoint => ({ x: spot.left, y: page.height - spot.top })

/** A pin as seen, in page points: its edge and the room it keeps to the next (`pinPixels`, `pinSpacing`). */
export interface SeenPin { size: number; spacing: number }
/** The pin as seen at this zoom, in page points: by click, by Enter and by drag alike (E2). */
export const seenPin = (zoom: number, touch: boolean): SeenPin => ({ size: pinPixels(zoom, touch) / zoom, spacing: pinSpacing(zoom, touch) })
const AT_FULL_SIZE: SeenPin = { size: COMMENT_PIN_SIZE, spacing: PIN_GAP }

/** Where a pin set or dropped at `point` stands: there, or – on another pin, as seen – the nearest place that touches none. */
export function clearOfPins(point: StrokePoint, others: readonly StrokePoint[], page: Bounds, seen: SeenPin = AT_FULL_SIZE): StrokePoint {
  const want = toSpot(placeComment(point, page), page)
  const size = Math.max(COMMENT_PIN_SIZE, seen.size), gap = Math.max(PIN_GAP, seen.spacing)
  const pins = others.map(other => boxAt(toSpot(other, page), size))
  const area = { width: page.width - COMMENT_PIN_SIZE + size, height: page.height - COMMENT_PIN_SIZE + size }
  const spot = nearest(want, [want, ...aroundPins(want, pins, size, area, gap)], size, pins, area, gap)
  return spot ? toPoint(spot, page) : toPoint(want, page)
}

/** „Neuer Kommentar daneben“: right below the comment with a gap – far enough that the pins as seen keep apart too –, touching no pin. */
export function besideComment(comment: StrokePoint, pins: readonly StrokePoint[], page: Bounds, seen: SeenPin = AT_FULL_SIZE): StrokePoint {
  const step = Math.max(COMMENT_PIN_SIZE, seen.size) + Math.max(BESIDE_GAP, seen.spacing)
  return clearOfPins({ x: comment.x + step, y: comment.y - step }, [comment, ...pins], page, seen)
}

const sameLine = (a: PageTextRect, b: PageTextRect) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2

/** The word the pin points at: the one under its point, or the nearest it covers. */
function pointedWord(anchor: Spot, covered: readonly PageTextRect[]): PageTextRect {
  const contains = (word: PageTextRect) => anchor.left >= word.left && anchor.left <= word.right && anchor.top >= word.top && anchor.top <= word.bottom
  const centre = (word: PageTextRect) => Math.hypot((word.left + word.right) / 2 - anchor.left, (word.top + word.bottom) / 2 - anchor.top)
  return covered.find(contains) ?? [...covered].sort((a, b) => centre(a) - centre(b))[0]
}

/** Beside its line a pin has its middle just under the line: the fine line to the note then runs under the words, not through them. */
const besideLineTop = (target: PageTextRect, size: number) => target.bottom + LEADER_DROP - size / 2

/** Places at the edge of the word the pin points at: before and after each word of its line, above and below the word. */
function besideWords(anchor: Spot, target: PageTextRect, words: readonly PageTextRect[], size: number): Spot[] {
  const top = besideLineTop(target, size)
  const line = words.filter(word => sameLine(word, target))
  return [
    { left: anchor.left, top: target.top - size - PIN_GAP }, { left: anchor.left, top: target.bottom + PIN_GAP },
    ...line.flatMap(word => [{ left: word.right + PIN_GAP, top }, { left: word.left - size - PIN_GAP, top }]),
  ]
}

/**
 * Places further off, for dense text where nothing near the word is free (T27.2): before the start and after the end of the
 * line, and in the column of the point between two lines or above and below the paragraph.
 */
function offText(anchor: Spot, target: PageTextRect, words: readonly PageTextRect[], size: number): Spot[] {
  const top = besideLineTop(target, size)
  const line = words.filter(word => sameLine(word, target))
  const start = Math.min(...line.map(word => word.left)), end = Math.max(...line.map(word => word.right))
  const column = words.filter(word => word.left < anchor.left + size && anchor.left < word.right)
  return [
    { left: start - size - PIN_GAP, top }, { left: end + PIN_GAP, top },
    ...column.flatMap(word => [{ left: anchor.left, top: word.top - size - PIN_GAP }, { left: anchor.left, top: word.bottom + PIN_GAP }]),
  ]
}

/**
 * Where each pin of a page is drawn (page points, origin top left, `size` the pin as seen): at its point on free paper; on a
 * word beside it where there is room near by, else beside its line or between the lines; never on another pin. `pins` in
 * reading order, `words` the boxes of the page's words.
 */
export function pinSpots(pins: readonly { id: string; left: number; top: number }[], words: readonly PageTextRect[], page: { width: number; height: number }, size: number, spacing = PIN_GAP): Map<string, PinSpot> {
  const anchors = pins.map(pin => ({ id: pin.id, spot: { left: Math.max(0, Math.min(page.width - size, pin.left)), top: Math.max(0, Math.min(page.height - size, pin.top)) } }))
  const covered = new Map(anchors.map(({ id, spot }) => [id, words.filter(word => touches(boxAt(spot, size), word, 0))]))
  const spots = new Map<string, PinSpot>()
  const placed: PageTextRect[] = []
  // A drawn pin as an obstacle: grown so that the gap to it is `spacing`, while words keep the plain gap.
  const grow = spacing - PIN_GAP
  const keepOff = (spot: Spot): PageTextRect => { const box = boxAt(spot, size); return { left: box.left - grow, top: box.top - grow, right: box.right + grow, bottom: box.bottom + grow } }
  const place = (id: string, spot: PinSpot) => { spots.set(id, spot); placed.push(keepOff(spot)) }
  /** At its point, or off the pins already drawn. */
  const atPoint = (id: string, anchor: Spot) => {
    if (!placed.some(pin => touches(boxAt(anchor, size), pin, PIN_GAP))) return place(id, { kind: 'anchor', ...anchor })
    const clear = nearest(anchor, aroundPins(anchor, placed, size, page), size, [...words, ...placed], page, PIN_GAP)
      ?? nearest(anchor, aroundPins(anchor, placed, size, page), size, placed, page, PIN_GAP)
    place(id, clear ? { kind: 'apart', ...clear } : { kind: 'anchor', ...anchor })
  }
  // Pins on free paper first: they stay, and the pins that move off the text keep clear of them.
  for (const { id, spot } of anchors) if (!covered.get(id)!.length) atPoint(id, spot)
  const onText = anchors.filter(({ id }) => covered.get(id)!.length)
  onText.forEach(({ id, spot }, index) => {
    const waiting = onText.slice(index + 1).map(other => keepOff(other.spot))
    const reach = MAX_SHIFT * size
    const target = pointedWord(spot, covered.get(id)!)
    const near = besideWords(spot, target, words, size).filter(candidate => Math.hypot(candidate.left - spot.left, candidate.top - spot.top) <= reach)
    const obstacles = [...words, ...placed, ...waiting]
    const beside = nearest(spot, near, size, obstacles, page, PIN_GAP) ?? nearest(spot, offText(spot, target, words, size), size, obstacles, page, PIN_GAP)
    if (beside) place(id, { kind: 'beside-text', ...beside })
    else atPoint(id, spot)
  })
  return spots
}
