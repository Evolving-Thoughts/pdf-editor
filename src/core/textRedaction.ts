// Pending redaction areas from text: search hits or a text selection. Framework-free (ADR-004);
// the caller dispatches the result as one `replaceRedactions` command (ADR-002).
import { createId } from './model'
import type { Redaction } from './redactions'
import { fragmentRange, type SearchFragment, type SearchPoint } from './search'
import { glyphCover, snapAreas, type GlyphBox } from './textCover'
import { initialsAreas, wordUnits, type WordKeep } from './initials'
import type { PageTextRect } from './rects'

/** Text on one page: polygons in displayed page points with the origin at the top left, as search delivers them. */
export interface RedactionTarget {
  pageId: string
  size: { width: number; height: number }
  polygons: SearchPoint[][]
  /** The page's glyphs (pageGlyphs): an area that would cut one grows over it, so only whole glyphs are covered. */
  glyphs?: readonly GlyphBox[]
  /** `initials` (T39.12): every covered word keeps its first letter, per part of a hyphenated name. Needs `glyphs`. */
  keep?: WordKeep
}

/** Selected characters `[from, to)` of one search fragment (a PDF.js text item). */
export interface SelectedPart {
  fragment: number
  from: number
  to: number
}

/** Extra margin around the text quad, as a share of the line's height: glyph widths are estimates, accents reach above. */
const ALONG = 0.15, ACROSS = 0.12, MIN_PAD = 0.5, MIN_SIZE = 2

/** A padded text box; `vertical`: its line runs top to bottom, as on a page rotated by 90°. */
interface LineBox extends PageTextRect { vertical: boolean }

function paddedBox(polygon: SearchPoint[]): LineBox | null {
  if (polygon.length < 3 || !polygon.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return null
  let points = polygon, vertical = false
  if (polygon.length === 4) {
    // A text quad [top-left, top-right, bottom-right, bottom-left]: widen along and across the line.
    const [a, b, , d] = polygon
    const along = Math.hypot(b.x - a.x, b.y - a.y), across = Math.hypot(d.x - a.x, d.y - a.y)
    if (along > 0 && across > 0) {
      const u = { x: (b.x - a.x) / along, y: (b.y - a.y) / along }, v = { x: (d.x - a.x) / across, y: (d.y - a.y) / across }
      vertical = Math.abs(u.y) > Math.abs(u.x)
      const pu = Math.max(MIN_PAD, across * ALONG), pv = Math.max(MIN_PAD, across * ACROSS)
      const sign = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
      points = polygon.map((p, i) => ({ x: p.x + sign[i][0] * u.x * pu + sign[i][1] * v.x * pv, y: p.y + sign[i][0] * u.y * pu + sign[i][1] * v.y * pv }))
    }
  }
  const xs = points.map(p => p.x), ys = points.map(p => p.y)
  const box = { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
  if (points === polygon) {
    const pad = Math.max(MIN_PAD, Math.min(box.right - box.left, box.bottom - box.top) * ACROSS)
    return { left: box.left - pad, top: box.top - pad, right: box.right + pad, bottom: box.bottom + pad, vertical }
  }
  return { ...box, vertical }
}

const union = (a: PageTextRect, b: PageTextRect): PageTextRect => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })
const touches = (a: PageTextRect, b: PageTextRect) => a.left <= b.right + 1 && b.left <= a.right + 1 && a.top <= b.bottom + 1 && b.top <= a.bottom + 1

const overlap = (lowA: number, highA: number, lowB: number, highB: number) => Math.min(highA, highB) - Math.max(lowA, lowB)

/** Pieces of one line overlap clearly across it. */
function sameLine(a: LineBox, b: LineBox): boolean {
  if (a.vertical !== b.vertical) return false
  return a.vertical
    ? overlap(a.left, a.right, b.left, b.right) > Math.min(a.right - a.left, b.right - b.left) / 2
    : overlap(a.top, a.bottom, b.top, b.bottom) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2
}

/** Their union covers nothing outside the two boxes but a sliver as thin as the padding: lines of equal length. */
function flush(a: LineBox, b: LineBox): boolean {
  const thickness = Math.min(a.bottom - a.top, b.bottom - b.top, a.right - a.left, b.right - b.left)
  const slack = Math.max(MIN_PAD, thickness * ALONG)
  const near = (x: number, y: number) => Math.abs(x - y) <= slack
  return (near(a.left, b.left) && near(a.right, b.right)) || (near(a.top, b.top) && near(a.bottom, b.bottom))
}

/** Pieces of one line join. Lines join only where that covers no unmarked text: a partly selected first or last line
 * stays its own box, however many full lines lie between. */
function joinLines(boxes: LineBox[]): LineBox[] {
  const result = [...boxes]
  for (let joined = true; joined;) {
    joined = false
    for (let i = 0; i < result.length && !joined; i++)
      for (let j = i + 1; j < result.length && !joined; j++) {
        const a = result[i], b = result[j]
        if (!touches(a, b) || !(sameLine(a, b) || flush(a, b))) continue
        result.splice(j, 1)
        result[i] = { ...union(a, b), vertical: a.vertical }
        joined = true
      }
  }
  return result
}

/** The box clipped to the page and grown to the smallest area, as every text area is made; null when it lies off the page. */
export function onPage(box: PageTextRect, size: RedactionTarget['size']): PageTextRect | null {
  const clipped = { left: Math.max(0, box.left), top: Math.max(0, box.top), right: Math.min(size.width, box.right), bottom: Math.min(size.height, box.bottom) }
  if (clipped.right <= clipped.left || clipped.bottom <= clipped.top) return null
  const grow = (low: number, high: number, max: number): [number, number] => {
    if (high - low >= MIN_SIZE) return [low, high]
    const start = Math.max(0, Math.min(max - MIN_SIZE, (low + high - MIN_SIZE) / 2))
    return [start, start + MIN_SIZE]
  }
  const [left, right] = grow(clipped.left, clipped.right, size.width), [top, bottom] = grow(clipped.top, clipped.bottom, size.height)
  return { left, top, right, bottom }
}

const covers = (outer: Redaction, inner: Omit<Redaction, 'id' | 'fill'>) => outer.pageId === inner.pageId &&
  outer.x <= inner.x + 0.5 && outer.y <= inner.y + 0.5 && outer.x + outer.width >= inner.x + inner.width - 0.5 && outer.y + outer.height >= inner.y + inner.height - 0.5

/** The text of the polygons as one padded box per line, in the polygons' coordinates. */
export const lineBoxes = (polygons: readonly SearchPoint[][]): PageTextRect[] =>
  joinLines(polygons.map(paddedBox).filter((box): box is LineBox => !!box)).map(({ left, top, right, bottom }) => ({ left, top, right, bottom }))

export const INITIALS_PADDING = { along: (height: number) => Math.max(MIN_PAD, height * ALONG), across: (height: number) => Math.max(MIN_PAD, height * ACROSS) }

/** The whole-word areas of one line again, each word but its initials (T39.12). Null when that cannot be done cleanly for
 *  every word they cover (a glyph without a known character, a word only partly under them, text not running left to right):
 *  the words are then covered whole. */
function withInitials(whole: readonly PageTextRect[], glyphs: readonly GlyphBox[]): PageTextRect[] | null {
  const covered = (glyph: GlyphBox) => whole.some(area => glyphCover(area, glyph) === 'full')
  const touched = wordUnits(glyphs).filter(unit => unit.some(glyph => whole.some(area => glyphCover(area, glyph) !== 'none')))
  if (!touched.length || touched.some(unit => !unit.every(covered))) return null
  const areas: PageTextRect[] = []
  for (const unit of touched) {
    const own = initialsAreas(unit, INITIALS_PADDING)
    if (!own) return null
    areas.push(...own)
  }
  return areas
}

/** New pending areas for the text, in page points with the origin at the bottom; areas already covered are left out. */
export function redactionMarks(existing: readonly Redaction[], targets: readonly RedactionTarget[], fill: Redaction['fill']): Redaction[] {
  const known = [...existing], added: Redaction[] = []
  for (const target of targets) {
    const boxes = lineBoxes(target.polygons)
    for (const raw of boxes) {
      const placed = onPage(raw, target.size)
      if (!placed) continue
      // A hit in one half of a word divided at a line end also covers the other half, with its own area.
      const whole = target.glyphs ? snapAreas(placed, target.glyphs).map(area => onPage(area, target.size)!) : [placed]
      const initials = target.keep === 'initials' && target.glyphs ? withInitials(whole, target.glyphs) : null
      const areas = initials ? initials.flatMap(area => onPage(area, target.size) ?? []) : whole
      for (const box of areas) {
        const place = { pageId: target.pageId, x: box.left, y: target.size.height - box.bottom, width: box.right - box.left, height: box.bottom - box.top }
        if (known.some(mark => covers(mark, place))) continue
        const mark: Redaction = { id: createId(), ...place, fill, origin: 'text', ...(initials ? { keep: 'initials' as const } : {}) }
        known.push(mark)
        added.push(mark)
      }
    }
  }
  return added
}

/** The polygons of selected characters, from the page's search fragments. */
export function selectionPolygons(fragments: readonly SearchFragment[], parts: readonly SelectedPart[]): SearchPoint[][] {
  return parts.flatMap(part => {
    const fragment = fragments[part.fragment]
    if (!fragment) return []
    const from = Math.max(0, part.from), to = Math.min(fragment.text.length, part.to)
    return to > from ? [fragmentRange(fragment, from, to)] : []
  })
}
