// The column beside the page (T25.3): notes and states stand there instead of on the text they are about.
// Screen pixels relative to the page's top-left corner, y downwards.

export interface Rect { left: number; top: number; right: number; bottom: number }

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

const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const inside = (a: Rect, area: Rect) => a.left >= area.left && a.top >= area.top && a.right <= area.right && a.bottom <= area.bottom

/** The first candidate inside the area that touches no obstacle. */
export function freeSpot(candidates: readonly Rect[], obstacles: readonly Rect[], area: Rect): Rect | null {
  return candidates.find(spot => inside(spot, area) && !obstacles.some(obstacle => overlaps(spot, obstacle))) ?? null
}

/** A state at a paragraph: the paragraph, its first line, the chip's size; `mark: false` for chips that may simply stay away. */
export interface Chip { id: string; block: Rect; line: Rect; width: number; height: number; mark?: boolean }

/** Where a state chip stands: in the column, on free paper near its paragraph, as a mark at the page edge beside the paragraph
 * (the words then stay with the paragraph's name and title), or nowhere. Never on a glyph. */
export type ChipPlace =
  | { kind: 'margin'; top: number }
  | { kind: 'paper'; box: Rect }
  | { kind: 'mark'; box: Rect }
  | { kind: 'none' }

const MARK_WIDTH = 3
const MARK_INSET = 3

export function placeChips(chips: readonly Chip[], text: readonly Rect[], page: { width: number; height: number }, margin: PageMargin): Map<string, ChipPlace> {
  const places = new Map<string, ChipPlace>()
  if (margin.kind === 'column') {
    const tops = stackMargin(chips.map(chip => ({ id: chip.id, want: chip.line.top - 2, height: chip.height })), { top: 0, bottom: page.height })
    for (const chip of chips) places.set(chip.id, { kind: 'margin', top: tops.get(chip.id)! })
    return places
  }
  const area = { left: 0, top: 0, right: page.width, bottom: page.height }
  const taken: Rect[] = []
  for (const chip of chips) {
    const { line, block, width, height } = chip
    const left = Math.max(4, Math.min(line.right - width, page.width - width - 4))
    const box = (x: number, y: number): Rect => ({ left: x, top: y, right: x + width, bottom: y + height })
    const spot = freeSpot([box(line.right + 8, line.top - 2), box(left, block.top - height - 2), box(left, block.bottom + 4)], [...text, ...taken], area)
    if (spot) {
      taken.push(spot)
      places.set(chip.id, { kind: 'paper', box: spot })
      continue
    }
    const bar = (x: number): Rect => ({ left: x, top: block.top, right: x + MARK_WIDTH, bottom: block.bottom })
    const mark = chip.mark === false ? null : freeSpot([bar(page.width - MARK_INSET - MARK_WIDTH), bar(MARK_INSET)], text, area)
    places.set(chip.id, mark ? { kind: 'mark', box: mark } : { kind: 'none' })
  }
  return places
}
