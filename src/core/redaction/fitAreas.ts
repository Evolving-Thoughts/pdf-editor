/**
 * Areas made from text (a search hit, a selection) shortened to the line they are meant for. Many files state an ascent and
 * descent far taller than the letters (Arial 1.04/−0.33 instead of 0.91/−0.21), and every glyph whose stated box touches an
 * area is removed: in ordinary line spacing that took the lines above and below, where no bar lies. The baseline of a glyph
 * is exact, so which line an area means is known; only its height is changed, never its width, and never so far that a glyph
 * of its own line would no longer be touched. What was cut off is kept as the margin that pixels are painted with.
 * An area drawn or placed by hand means all it lies on: it only spares letters it does not reach as they are drawn, as the
 * preview shows. If the reading of the finished page finds one left under it after all, the run repeats without shortening.
 */
import { boundsOf, corners, grow, inverse, map, overlaps, type Box, type Matrix, type Point, type RemovalArea } from './removeGeometry'

/** A glyph an area touches, in user space: its stated box and the part between the baseline and the height of an „x“. `ink`: how far letters are drawn, whatever the font states. `hidden`: invisible text (Tr 3). */
export interface TouchedGlyph { area: number; box: readonly Point[]; core: readonly Point[]; ink?: readonly Point[]; along: Point; hidden?: boolean }

/** The part of the em above the baseline that every line of text has to itself. */
export const CORE = { from: 0.1, to: 0.45 }
/** From below a „g“ or a bracket to above an „Ä“, in font sizes. */
export const INK = { from: -0.22, to: 0.92 }
/** Touching a letter by less is no touching, as in the preview (`textCover`), in points. */
const HAIR = 0.25
/** How far an area stays off the stated box of a neighbouring line, in points. */
const CLEARANCE = 0.05
const LEAST_HEIGHT = 2

/** Whether an outline could be a letter, or a piece of one, in the strip above or below the area that it was cut short by.
 *  Only rectangles and lines along the page can be rules, frames and backgrounds, told by their size; any other outline
 *  counts as soon as it runs through the strip, however wide (joined script). The full margin only takes more away. */
export function letterShape(outline: readonly Point[], reach: number, { box, wide }: { box: Box; wide?: Box }): boolean {
  if (!wide || !outline.length) return false
  // Across the line of text, also on a page whose lines run upwards in the file. Cut short both ways, around slanted text,
  // there is no line to tell a rule from a letter by: any outline in the strips counts.
  const lying = wide.y0 < box.y0 || wide.y1 > box.y1, both = lying && (wide.x0 < box.x0 || wide.x1 > box.x1)
  const upright = [{ ...wide, y1: box.y0 }, { ...wide, y0: box.y1 }], beside = [{ ...wide, x1: box.x0 }, { ...wide, x0: box.x1 }]
  const strips = (both ? [...upright, ...beside] : lying ? upright : beside)
    .filter(b => b.x1 > b.x0 && b.y1 > b.y0).map(b => grow(b, reach))
  const bounds = boundsOf(outline), next = (n: number) => outline[(n + 1) % outline.length], close = (a: number, b: number) => Math.abs(a - b) < 0.01
  const straight = outline.every(([x, y], n) => (close(x, bounds.x0) || close(x, bounds.x1)) && (close(y, bounds.y0) || close(y, bounds.y1)) && (close(x, next(n)[0]) || close(y, next(n)[1])))
  if (!straight || both) return outline.some((point, n) => strips.some(strip => overlaps([point, next(n)], strip)))
  const shape = grow(bounds, reach)
  if (!strips.some(strip => overlaps(corners(bounds), strip))) return false
  const turn = (b: Box): Box => lying ? b : { x0: b.y0, x1: b.y1, y0: b.x0, y1: b.x1 }
  const s = turn(shape), a = turn(box), w = turn(wide), tall = w.y1 - w.y0
  if (s.x0 <= a.x0 && s.x1 >= a.x1 || s.y0 < w.y0 - tall / 2 || s.y1 > w.y1 + tall / 2) return false
  if (s.x0 < a.x0 - tall || s.x1 > a.x1 + tall) return false
  return !(s.x1 - s.x0 > tall && s.y1 - s.y0 < tall * 0.15)
}

/** `areas` in the order of the glyphs' `area`; `toUser`: page display coordinates to user space. The areas again, shortened where needed. */
export function fitAreas(areas: readonly RemovalArea[], glyphs: readonly TouchedGlyph[], toUser: Matrix): RemovalArea[] {
  const shown = inverse(toUser)
  if (!shown) return [...areas]
  const bounds = (points: readonly Point[]): Box => boundsOf(points.map(([x, y]) => map(shown, x, y)))
  return areas.map((area, index) => {
    if (!area.fromText && !area.byHand) return area
    const own = glyphs.filter(glyph => glyph.area === index)
    // Only text running along the page's lines, or all of it up or down the page: for any other, neither height nor width separates the lines.
    const runs = (up: boolean) => own.every(({ along: [x, y] }) => { const dx = shown[0] * x + shown[2] * y, dy = shown[1] * x + shown[3] * y; return up ? Math.abs(dx) < Math.abs(dy) * 0.01 : Math.abs(dy) < Math.abs(dx) * 0.01 })
    const upright = !runs(false)
    if (upright && !runs(true)) return area
    /** Across the lines: the height of the page, for turned text its width. */
    const across = (points: readonly Point[]): Box => { const b = bounds(points); return upright ? { x0: b.y0, x1: b.y1, y0: b.x0, y1: b.x1 } : b }
    const low = upright ? area.x : area.y, high = low + (upright ? area.width : area.height), middle = (low + high) / 2
    const lines = own.map(glyph => ({ box: across(glyph.box), core: across(glyph.core), ink: across(glyph.ink ?? glyph.box) }))
    // By hand every letter is meant that the area lies on, however little.
    const reached = ({ ink }: { ink: Box }) => ink.y0 < high - HAIR && ink.y1 > low + HAIR
    const meant = lines.filter(line => area.byHand ? reached(line) : (line.core.y0 + line.core.y1) / 2 > low && (line.core.y0 + line.core.y1) / 2 < high)
    if (!meant.length || meant.length === lines.length) return area
    // The lowest the top may go and the highest the bottom may go: every glyph meant stays touched in its middle.
    // By hand it may lie on the edge of a letter only, which then has to stay touched there.
    const leastTop = Math.max(...meant.map(({ core, ink }) => area.byHand ? Math.min(high, Math.max(core.y1, ink.y0 + CLEARANCE)) : core.y1))
    const mostBottom = Math.min(...meant.map(({ core, ink }) => area.byHand ? Math.max(low, Math.min(core.y0, ink.y1 - CLEARANCE)) : core.y0))
    let top = high, bottom = low
    for (const line of lines) {
      if (meant.includes(line)) continue
      if ((line.core.y0 + line.core.y1) / 2 > middle) { const edge = line.box.y0 - CLEARANCE; if (edge >= leastTop) top = Math.min(top, edge) }
      else { const edge = line.box.y1 + CLEARANCE; if (edge <= mostBottom) bottom = Math.max(bottom, edge) }
    }
    if ((top === high && bottom === low) || top - bottom < LEAST_HEIGHT) return area
    const margin = { above: 0, below: 0, ...area.margin }
    return upright ? { ...area, x: bottom, width: top - bottom, margin: { ...margin, left: (margin.left ?? 0) + bottom - low, right: (margin.right ?? 0) + high - top } }
      : { ...area, y: bottom, height: top - bottom, margin: { ...margin, above: margin.above + high - top, below: margin.below + bottom - low } }
  })
}
