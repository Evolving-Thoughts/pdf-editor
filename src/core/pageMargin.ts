// The column beside the page (T25.3): notes and states stand there instead of on the text they are about.
// Screen pixels relative to the page's top-left corner, y downwards.


import type { ScreenRect } from './rects'
/** From the page edge to the column. */
export const MARGIN_GAP = 12
/** The column keeps this far from the edge of the view. */
const MARGIN_EDGE = 8
/** Narrower than this, a line in the column says too little to be worth it. */
const MARGIN_MIN = 88
/** Never wider than a note at 100 %. */
export const MARGIN_MAX = 200
/** Between two entries stacked in the column. */
const STACK_GAP = 4

/** Right of the page: a column for notes and states, or no room for one (phones, narrow views, a bar beside the page). */
export type PageMargin =
  | { kind: 'column'; left: number; width: number }
  | { kind: 'none' }

/** The free width right of a page centred in `space`. */
export const centeredGutter = (space: number, page: number) => Math.max(0, (space - page) / 2)

export function pageMargin(page: number, gutter: number, max = MARGIN_MAX, min = MARGIN_MIN): PageMargin {
  const width = Math.floor(Math.min(max, gutter - MARGIN_GAP - MARGIN_EDGE))
  return width >= min ? { kind: 'column', left: page + MARGIN_GAP, width } : { kind: 'none' }
}

/** The column of the states in „Text ändern“: right of the page, or left of it (`left` is then negative). */
export type StateColumn =
  | { kind: 'column'; side: 'right' | 'left'; left: number; width: number }
  | { kind: 'none' }

/** „Text ändern“ (T26.13b): its page stands where the document's does, also where the open panel moved it right; the states
 * then take the room that move left on the page's left. `right`, `left`: the free width on either side of the page. */
export function stateColumn(page: number, right: number, left: number, max = MARGIN_MAX): StateColumn {
  const beside = pageMargin(page, right, max)
  if (beside.kind === 'column') return { ...beside, side: 'right' }
  const width = Math.floor(Math.min(max, left - MARGIN_GAP - MARGIN_EDGE))
  return width >= MARGIN_MIN ? { kind: 'column', side: 'left', left: -MARGIN_GAP - width, width } : { kind: 'none' }
}

/** An entry in the column: where it wants its top (beside what it is about) and how high it is. */
export interface MarginEntry { id: string; want: number; height: number }

/** Tops in the column: each entry as close to its place as it can be without touching another, in the order of their places.
 * At the bottom the stack moves up; if it is taller than the area, it starts at the top and runs on below. */
export function stackMargin(entries: readonly MarginEntry[], area: { top: number; bottom: number }, gap = STACK_GAP): Map<string, number> {
  const order = entries.map((entry, index) => ({ entry, index })).sort((a, b) => a.entry.want - b.entry.want || a.index - b.index).map(item => item.entry)
  const tops = order.map(entry => entry.want)
  const down = () => order.forEach((_, i) => { tops[i] = Math.max(tops[i], area.top, i ? tops[i - 1] + order[i - 1].height + gap : -Infinity) })
  down()
  for (let i = order.length - 1, limit = area.bottom; i >= 0; i--) {
    tops[i] = Math.min(tops[i], limit - order[i].height)
    limit = tops[i] - gap
  }
  down()
  return new Map(order.map((entry, i) => [entry.id, tops[i]]))
}

const overlaps = (a: ScreenRect, b: ScreenRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const inside = (a: ScreenRect, area: ScreenRect) => a.left >= area.left && a.top >= area.top && a.right <= area.right && a.bottom <= area.bottom

/** The first candidate inside the area that touches no obstacle. */
export function freeSpot(candidates: readonly ScreenRect[], obstacles: readonly ScreenRect[], area: ScreenRect): ScreenRect | null {
  return candidates.find(spot => inside(spot, area) && !obstacles.some(obstacle => overlaps(spot, obstacle))) ?? null
}

/** A state at a paragraph: the paragraph, its first line, the chip's size; `mark: false` for chips that may simply stay away. */
export interface Chip { id: string; block: ScreenRect; line: ScreenRect; width: number; height: number; mark?: boolean }

/** Where a state chip stands: in the column, on free paper near its paragraph, as a mark at the page edge beside the paragraph
 * (the words then stay with the paragraph's name and title), or nowhere. Never on a glyph. */
export type ChipPlace =
  | { kind: 'margin'; top: number }
  | { kind: 'paper'; box: ScreenRect }
  | { kind: 'mark'; box: ScreenRect }
  | { kind: 'none' }

const MARK_WIDTH = 3
const MARK_INSET = 3

/** A stretch of the column something else already stands in (a note, T26.8). */
export interface Band { top: number; bottom: number }

/** Tops in the column below `taken`: each chip at its stacked place or the first spot under the bands it would meet.
 * A chip that would run past the page bottom gets no top. */
function clearOfBands(chips: readonly Chip[], tops: ReadonlyMap<string, number>, taken: readonly Band[], bottom: number): Map<string, number> {
  const result = new Map<string, number>()
  const order = [...chips].sort((a, b) => tops.get(a.id)! - tops.get(b.id)!)
  const bands = [...taken]
  for (const chip of order) {
    let top = tops.get(chip.id)!
    for (let moved = true; moved;) {
      moved = false
      for (const band of bands) if (top < band.bottom && band.top < top + chip.height) { top = band.bottom + STACK_GAP; moved = true }
    }
    if (top + chip.height > bottom) continue
    result.set(chip.id, top)
    bands.push({ top: top - STACK_GAP, bottom: top + chip.height })
  }
  return result
}

/** `taken`: stretches of the column others stand in; a chip keeps clear of them and goes to the paper when the column has no room left. */
export function placeChips(chips: readonly Chip[], text: readonly ScreenRect[], page: { width: number; height: number }, margin: PageMargin, taken: readonly Band[] = []): Map<string, ChipPlace> {
  const places = new Map<string, ChipPlace>()
  let rest = chips
  if (margin.kind === 'column') {
    const stacked = stackMargin(chips.map(chip => ({ id: chip.id, want: chip.line.top - 2, height: chip.height })), { top: 0, bottom: page.height })
    const tops = taken.length ? clearOfBands(chips, stacked, taken, page.height) : stacked
    for (const chip of chips) if (tops.has(chip.id)) places.set(chip.id, { kind: 'margin', top: tops.get(chip.id)! })
    rest = chips.filter(chip => !tops.has(chip.id))
    if (!rest.length) return places
  }
  const area = { left: 0, top: 0, right: page.width, bottom: page.height }
  const onPaper: ScreenRect[] = []
  for (const chip of rest) {
    const { line, block, width, height } = chip
    const left = Math.max(4, Math.min(line.right - width, page.width - width - 4))
    const box = (x: number, y: number): ScreenRect => ({ left: x, top: y, right: x + width, bottom: y + height })
    const spot = freeSpot([box(line.right + 8, line.top - 2), box(left, block.top - height - 2), box(left, block.bottom + 4)], [...text, ...onPaper], area)
    if (spot) {
      onPaper.push(spot)
      places.set(chip.id, { kind: 'paper', box: spot })
      continue
    }
    const bar = (x: number): ScreenRect => ({ left: x, top: block.top, right: x + MARK_WIDTH, bottom: block.bottom })
    const mark = chip.mark === false ? null : freeSpot([bar(page.width - MARK_INSET - MARK_WIDTH), bar(MARK_INSET)], text, area)
    places.set(chip.id, mark ? { kind: 'mark', box: mark } : { kind: 'none' })
  }
  return places
}

/** A floating label (a note on hover, a hint) of `size` near `anchor` that touches no text and keeps `gap` from it and the anchor.
 * First at the anchor's height, as close beside it as the line allows (right before left), so it stands beside the lines
 * instead of over them; else the nearest free row above or below. None farther than `reach` or on a page full of text. */
export function besideText(anchor: ScreenRect, size: { width: number; height: number }, text: readonly ScreenRect[], page: { width: number; height: number }, reach = Infinity, gap = 4): ScreenRect | null {
  const { width, height } = size
  const obstacles = [...text, anchor]
  const distance = (spot: ScreenRect) => Math.hypot(Math.max(0, anchor.left - spot.right, spot.left - anchor.right), Math.max(0, anchor.top - spot.bottom, spot.top - anchor.bottom))
  /** The nearest free spot in the row starting at `top`, or null. */
  const inRow = (top: number): { spot: ScreenRect; cost: number } | null => {
    if (top < gap || top + height > page.height - gap) return null
    const blocked = obstacles.filter(box => box.top - gap < top + height && top < box.bottom + gap)
      .map(box => [box.left - gap, box.right + gap] as const).sort((a, b) => a[0] - b[0])
    let best: { spot: ScreenRect; cost: number } | null = null
    let from = gap
    const consider = (start: number, end: number) => {
      if (end - start < width) return
      for (const [want, bias] of [[anchor.right + gap, 0], [anchor.left - gap - width, 0.01]] as const) {
        const left = Math.max(start, Math.min(want, end - width))
        const spot = { left, top, right: left + width, bottom: top + height }
        const cost = distance(spot) + bias
        if (!best || cost < best.cost) best = { spot, cost }
      }
    }
    for (const [left, right] of blocked) { consider(from, Math.min(left, page.width - gap)); from = Math.max(from, right) }
    consider(from, page.width - gap)
    return best
  }
  const pick = (tops: readonly number[]) => tops.map(inRow).filter(found => found && found.cost <= reach)
    .reduce<{ spot: ScreenRect; cost: number } | null>((best, found) => !best || found!.cost < best.cost ? found : best, null)
  const beside = pick([anchor.top, (anchor.top + anchor.bottom - height) / 2])
  if (beside) return beside.spot
  const rows = text.flatMap(box => [box.bottom + gap, box.top - gap - height]).concat(anchor.bottom + gap, anchor.top - gap - height)
  return pick(rows)?.spot ?? null
}
