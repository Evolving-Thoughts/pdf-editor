// Touch targets on the page (T25.4, T26.10): paragraph hits in „Text ändern“ and the handles of a selected textbox.
// Units are the caller's (text points or screen pixels), y downwards.
import type { PageTextRect, ScreenRect } from './rects'

/** A line's box in either system with y downwards: the rules are the same. */
type DownRect = ScreenRect | PageTextRect


/** How far a line's target reaches beyond the line on each side. */
export interface Reach { up: number; down: number; left: number; right: number }

const sharesWidth = (a: DownRect, b: DownRect) => a.left < b.right && b.left < a.right
const sharesHeight = (a: DownRect, b: DownRect) => a.top < b.bottom && b.top < a.bottom

/** One side of a line: free paper up to the nearest other target, shared halfway inside its own paragraph. */
interface Side { half: number; whole: number; internal: boolean; blocked: boolean; neighbours: Array<{ index: number; gap: number }> }

/**
 * Each line's target grows to `min` high and, if narrower, to `min` wide (T26.10: „Name:“).
 * - Sideways it takes free paper, at most halfway to a word in the same row and never off the page.
 * - Up and down it takes free paper towards the nearest line that shares some width. Lines of one paragraph (`groups`) share
 *   the space between them halfway; towards another paragraph a line may take more than half when that neighbour needs less
 *   (a paragraph already `min` high needs nothing), so a heading in dense text grows into the gap instead of the paragraph.
 * No target ever meets another one or another line; what one side cannot take, the other takes.
 */
export function touchReach(lines: readonly DownRect[], min: number, page: { top: number; bottom: number; left?: number; right?: number }, groups?: readonly (string | undefined)[]): Reach[] {
  const pageLeft = page.left ?? -Infinity, pageRight = page.right ?? Infinity
  const group = (i: number) => groups?.[i] ?? `#${i}`
  const extent = new Map<string, { top: number; bottom: number }>()
  lines.forEach((line, i) => {
    const e = extent.get(group(i))
    extent.set(group(i), e ? { top: Math.min(e.top, line.top), bottom: Math.max(e.bottom, line.bottom) } : { top: line.top, bottom: line.bottom })
  })

  // Sideways first: a wider target meets other lines above and below, so the vertical pass works on the widened boxes.
  const sideways = lines.map((line, i) => {
    const missing = Math.max(0, min - (line.right - line.left))
    if (!missing) return { left: 0, right: 0 }
    let left = line.left - pageLeft, right = pageRight - line.right
    lines.forEach((other, j) => {
      if (j === i || !sharesHeight(line, other)) return
      if (other.right <= line.left) left = Math.min(left, (line.left - other.right) / 2)
      else if (other.left >= line.right) right = Math.min(right, (other.left - line.right) / 2)
      else { left = 0; right = 0 }
    })
    left = Math.max(0, left); right = Math.max(0, right)
    let l = Math.min(left, missing / 2)
    const r = Math.min(right, missing - l)
    l = Math.min(left, missing - r)
    return { left: l, right: r }
  })
  const wide = lines.map((line, i) => ({ ...line, left: line.left - sideways[i].left, right: line.right + sideways[i].right }))

  const sides = wide.map((line, i) => {
    const up: Side = { half: line.top - page.top, whole: line.top - page.top, internal: false, blocked: false, neighbours: [] }
    const down: Side = { half: page.bottom - line.bottom, whole: page.bottom - line.bottom, internal: false, blocked: false, neighbours: [] }
    let nearestUp = Infinity, nearestDown = Infinity
    wide.forEach((other, j) => {
      if (j === i || !sharesWidth(line, other)) return
      const same = group(i) === group(j)
      const towards = (side: Side, gap: number, nearest: number) => {
        side.half = Math.min(side.half, gap / 2)
        side.whole = Math.min(side.whole, same ? gap / 2 : gap)
        if (!same) side.neighbours.push({ index: j, gap })
        if (gap < nearest) side.internal = same
        return Math.min(nearest, gap)
      }
      if (other.bottom <= line.top) nearestUp = towards(up, line.top - other.bottom, nearestUp)
      else if (other.top >= line.bottom) nearestDown = towards(down, other.top - line.bottom, nearestDown)
      // Boxes that overlap (tight leading): neither grows towards the other.
      else if (other.top + other.bottom < line.top + line.bottom) up.blocked = true
      else if (other.top + other.bottom > line.top + line.bottom) down.blocked = true
    })
    return { up, down }
  })
  const members = new Map<string, number[]>()
  lines.forEach((_, i) => members.set(group(i), [...(members.get(group(i)) ?? []), i]))
  const missing = (key: string) => { const e = extent.get(key)!; return Math.max(0, min - (e.bottom - e.top)) }
  type Room = { up: number; down: number }

  /** What each line would take with `room` on each side. A paragraph takes what it misses from the side with free paper first
   * (no other line there), so the gap towards a neighbour stays for the neighbour; between two sides alike, half each, and what
   * one side cannot take the other takes. Inside a paragraph the lines fill the space between them. */
  const desires = (room: Room[]) => {
    const want: Room[] = lines.map(() => ({ up: 0, down: 0 }))
    for (const [key, list] of members) {
      const outward = (dir: 'up' | 'down') => list.filter(i => !sides[i][dir].internal)
      const roomOf = (dir: 'up' | 'down') => { const out = outward(dir); return out.length ? Math.min(...out.map(i => sides[i][dir].blocked ? 0 : Math.max(0, room[i][dir]))) : 0 }
      const freeOf = (dir: 'up' | 'down') => outward(dir).every(i => !sides[i][dir].neighbours.length)
      const need = missing(key), roomUp = roomOf('up'), roomDown = roomOf('down')
      let up: number, down: number
      if (freeOf('up') && !freeOf('down')) { up = Math.min(roomUp, need); down = Math.min(roomDown, need - up) }
      else if (freeOf('down') && !freeOf('up')) { down = Math.min(roomDown, need); up = Math.min(roomUp, need - down) }
      else { up = Math.min(roomUp, need / 2); down = Math.min(roomDown, need - up); up = Math.min(roomUp, need - down) }
      for (const i of list) {
        const at = (dir: 'up' | 'down', share: number) => sides[i][dir].blocked ? 0 : Math.max(0, sides[i][dir].internal ? room[i][dir] : Math.min(room[i][dir], share))
        want[i] = { up: at('up', up), down: at('down', down) }
      }
    }
    return want
  }
  /** The most a side may take so that, with what each neighbour wants, the two never meet: half the gap, or more if the neighbour wants less. */
  const caps = (wants: Room[]) => sides.map(({ up, down }) => {
    const cap = (side: Side, facing: 'up' | 'down') => side.neighbours.reduce((most, { index, gap }) => Math.min(most, Math.max(gap / 2, gap - wants[index][facing])), side.internal ? side.half : side.whole)
    return { up: cap(up, 'down'), down: cap(down, 'up') }
  })
  const height = (i: number) => { const e = extent.get(group(i))!; return e.bottom - e.top }
  /** In a gap between two paragraphs the lower one (a heading, „Name:“) goes first: the taller one keeps what the lower one leaves. */
  const yielding = (wants: Room[]) => wants.map((want, i) => {
    const leave = (dir: 'up' | 'down', facing: 'up' | 'down') => sides[i][dir].neighbours.reduce((most, { index, gap }) =>
      height(index) < height(i) && missing(group(index)) ? Math.min(most, Math.max(0, gap - wants[index][facing])) : most, want[dir])
    return { up: leave('up', 'down'), down: leave('down', 'up') }
  })
  // Twice: the first round learns how much each neighbour leaves, the second spends it on the other side where one is cut.
  let wants = yielding(desires(sides.map(({ up, down }) => ({ up: up.whole, down: down.whole }))))
  wants = yielding(desires(caps(wants)))
  const limit = caps(wants)
  const taken = wants.map((want, i) => ({ up: Math.min(want.up, limit[i].up), down: Math.min(want.down, limit[i].down) }))
  // A line still short of `min` fills a gap narrower than a fingertip up to halfway, as far as the neighbour leaves it, so no tap
  // between two lines that each grew elsewhere falls into a hole.
  const fill = (i: number, dir: 'up' | 'down') => {
    const side = sides[i][dir], facing = dir === 'up' ? 'down' : 'up'
    if (side.blocked || !side.neighbours.some(({ gap }) => gap < min) || !missing(group(i))) return taken[i][dir]
    const most = side.neighbours.reduce((m, { index, gap }) => Math.min(m, gap / 2, gap - taken[index][facing]), side.half)
    return Math.max(taken[i][dir], most)
  }
  return lines.map((_, i) => ({ up: fill(i, 'up'), down: fill(i, 'down'), ...sideways[i] }))
}

/** Where a handle of a selected textbox stands: beside the box (grip left, rotation right), below or above its corner. */
export type HandleSide = 'beside' | 'below' | 'above'

const overlaps = (a: ScreenRect, b: ScreenRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** A spot in the frame of a box turned by `degrees` (clockwise on screen) around `origin`: its bounding box on the page. */
export function spotOnPage(spot: ScreenRect, origin: { x: number; y: number }, degrees: number): ScreenRect {
  if (!degrees) return spot
  const a = degrees * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a)
  const corners = [[spot.left, spot.top], [spot.right, spot.top], [spot.left, spot.bottom], [spot.right, spot.bottom]].map(([x, y]) => ({
    x: origin.x + (x - origin.x) * cos - (y - origin.y) * sin,
    y: origin.y + (x - origin.x) * sin + (y - origin.y) * cos,
  }))
  return { left: Math.min(...corners.map(c => c.x)), top: Math.min(...corners.map(c => c.y)), right: Math.max(...corners.map(c => c.x)), bottom: Math.max(...corners.map(c => c.y)) }
}

export interface HandleOptions {
  /** The box's text baseline: a handle beside a low box ends there, above a form line under the text. */
  baseline?: number
  /** The box is turned by this many degrees around `origin`; the spots are checked where they stand on the page. */
  rotation?: number
  origin?: { x: number; y: number }
  /** True where the page shows ink (form lines, drawings) in that page rectangle. */
  ink?: (spot: ScreenRect) => boolean
}

/** The first side whose handle touches no text and no ink: beside, else below (the settings bar usually stands above), else above;
 * with text everywhere it stays beside. A form label left of the box therefore stays readable. Turned boxes are placed the same
 * way, in their own frame (T26.10). `besideTop` is where the handles beside the box start, relative to its top. */
export function handlePlaces(box: ScreenRect, text: readonly ScreenRect[], handle: { size: number; gap: number }, options: HandleOptions = {}): { grip: HandleSide; rotate: HandleSide; besideTop: number } {
  const { size, gap } = handle
  const { baseline, rotation = 0, origin = { x: box.left, y: box.top }, ink } = options
  const free = (spot: ScreenRect) => {
    const onPage = spotOnPage(spot, origin, rotation)
    return !text.some(glyph => overlaps(onPage, glyph)) && !ink?.(onPage)
  }
  const first = (spots: Record<HandleSide, ScreenRect>) => (['beside', 'below', 'above'] as const).find(side => free(spots[side])) ?? 'beside'
  const besideAt = baseline === undefined ? box.top : Math.min(box.top, baseline - size)
  const below = box.bottom + gap, above = box.top - gap - size
  const atLeft = box.left - size / 2, atRight = box.right - size / 2
  return {
    grip: first({
      beside: { left: box.left - gap - size, top: besideAt, right: box.left - gap, bottom: besideAt + size },
      below: { left: atLeft, top: below, right: atLeft + size, bottom: below + size },
      above: { left: atLeft, top: above, right: atLeft + size, bottom: above + size },
    }),
    rotate: first({
      beside: { left: box.right + gap, top: besideAt, right: box.right + gap + size, bottom: besideAt + size },
      below: { left: atRight, top: below, right: atRight + size, bottom: below + size },
      above: { left: atRight, top: above, right: atRight + size, bottom: above + size },
    }),
    besideTop: besideAt - box.top,
  }
}
