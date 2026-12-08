// Textmarker over text: a drawn marker snaps onto the lines and whole words it crosses, a text selection becomes
// one marker per line. Framework-free (ADR-004); the caller dispatches the markers as one command.
import type { ShapeOverlay, StrokePoint } from './model'
import { createShape, type ShapeStyle } from './shapes'
import { wordBoxes, type GlyphBox } from './textCover'
import { lineBoxes } from './textRedaction'
import type { PageTextRect } from './rects'
import type { SearchPoint } from './search'

/** A word lying in the drawn range by less than this is not crossed. In points. */
const TOLERANCE = 0.25

const union = (a: PageTextRect, b: PageTextRect): PageTextRect =>
  ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })
const sameLine = (a: PageTextRect, b: PageTextRect) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2

const middle = (box: PageTextRect) => (box.top + box.bottom) / 2
const holds = (box: PageTextRect, y: number) => box.top <= y && y <= box.bottom
/** Two boxes share a line when each one's middle lies in the other: a tall sign (a note, a big initial) does not bind
 * the lines it reaches over. */
const oneLine = (a: PageTextRect, b: PageTextRect) => holds(a, middle(b)) && holds(b, middle(a))

/** The page's words grouped into lines, top to bottom. Each line is seeded by its smallest word, whose height stands
 * for the line's: a tall sign on it does not make the line reach its neighbours. */
function textLines(glyphs: readonly GlyphBox[]): { seed: PageTextRect; words: PageTextRect[] }[] {
  const lines: { seed: PageTextRect; words: PageTextRect[] }[] = []
  const words = [...new Set(wordBoxes(glyphs))].sort((a, b) => (a.bottom - a.top) - (b.bottom - b.top))
  for (const word of words) {
    const line = lines.find(each => oneLine(each.seed, word))
    if (line) line.words.push(word); else lines.push({ seed: word, words: [word] })
  }
  return lines.sort((a, b) => a.seed.top - b.seed.top)
}

/** The bands a marker drawn along `points` (origin at the bottom) covers: on every line its path crosses, the whole
 * words between its left and right end; a path between lines takes the nearest line within `reach`. None without text. */
export function markerBands(points: readonly StrokePoint[], glyphs: readonly GlyphBox[], pageHeight: number, reach: number): PageTextRect[] {
  if (!points.length || !glyphs.length) return []
  const xs = points.map(p => p.x), ys = points.map(p => pageHeight - p.y)
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
  const lines = textLines(glyphs)
  let hit = lines.filter(line => line.seed.top <= bottom && line.seed.bottom >= top)
  if (!hit.length) {
    const distance = (line: { seed: PageTextRect }) => Math.max(line.seed.top - bottom, top - line.seed.bottom)
    const nearest = lines.reduce<{ seed: PageTextRect } | null>((best, line) => distance(line) <= reach && (!best || distance(line) < distance(best)) ? line : best, null)
    hit = lines.filter(line => line === nearest)
  }
  return hit.flatMap(line => {
    const crossed = line.words.filter(word => Math.min(right, word.right) - Math.max(left, word.left) > -TOLERANCE)
    return crossed.length ? [crossed.reduce(union)] : []
  })
}

/** The selected text's polygons (origin at the top) as one band per line, gaps between the pieces of a line filled. */
export function selectionBands(polygons: readonly SearchPoint[][]): PageTextRect[] {
  const bands: PageTextRect[] = []
  for (const box of lineBoxes(polygons)) {
    const index = bands.findIndex(band => sameLine(band, box))
    if (index < 0) bands.push(box); else bands[index] = union(bands[index], box)
  }
  return bands
}

/** One straight marker per band, as tall as its line. */
export function bandMarkers(bands: readonly PageTextRect[], pageId: string, pageHeight: number, style: ShapeStyle): ShapeOverlay[] {
  return bands.flatMap(band => {
    const height = band.bottom - band.top, y = pageHeight - (band.top + band.bottom) / 2
    if (!(height > 0) || !(band.right > band.left)) return []
    const half = height / 2, points = band.right - band.left > height
      ? [{ x: band.left + half, y }, { x: band.right - half, y }]
      : [{ x: (band.left + band.right) / 2, y }]
    return createShape('marker', points, pageId, { ...style, strokeWidth: height }) ?? []
  })
}
