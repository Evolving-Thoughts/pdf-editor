// Where each character of a PDF.js text item really starts. PDF.js gives an item's text and whole width only; the widths inside
// it had to be estimated with another font, and a redaction then took the first or last letter of the word beside it along.
// The page's operator list holds every drawn glyph with its own width: replayed here and matched to the items. An item that does
// not match keeps its estimate. Free of browser APIs, like pageText.ts.
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api'
import { compose, IDENTITY, map, translate, type Matrix, type Point } from '../redaction/removeGeometry'

interface OperatorList { fnArray: readonly number[]; argsArray: readonly unknown[] }
type Operators = Readonly<Record<'save' | 'restore' | 'transform' | 'paintFormXObjectBegin' | 'paintFormXObjectEnd' | 'beginText' | 'setFont' | 'setGState' | 'setCharSpacing' | 'setWordSpacing'
  | 'setHScale' | 'setLeading' | 'setTextRise' | 'moveText' | 'setLeadingMoveText' | 'setTextMatrix' | 'nextLine' | 'showText', number>>
interface DrawnGlyph { text: string; start: Point; end: Point }
interface FontGlyph { unicode?: string; width?: number; isSpace?: boolean }
interface State { ctm: Matrix; size: number; Tc: number; Tw: number; Th: number; TL: number; rise: number }

/** Every glyph the page draws, in drawing order, in user space. Spacing counts to the gap after a glyph, not to the glyph. */
function drawnGlyphs(list: OperatorList, OPS: Operators, normalize: (text: string) => string): DrawnGlyph[] {
  const glyphs: DrawnGlyph[] = [], stack: State[] = []
  let gs: State = { ctm: IDENTITY, size: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, rise: 0 }, tm: Matrix = IDENTITY, line: Matrix = IDENTITY
  const move = (x: number, y: number) => { line = compose(translate(x, y), line); tm = line }
  const matrix = (args: readonly unknown[]) => {
    const values = args.length === 1 ? args[0] as ArrayLike<number> | null : args as ArrayLike<number>
    return values?.length === 6 ? Array.from(values) as unknown as Matrix : IDENTITY
  }
  list.fnArray.forEach((fn, index) => {
    const args = (list.argsArray[index] ?? []) as unknown[], [first, second] = args as number[]
    switch (fn) {
      case OPS.save: stack.push(gs); break
      case OPS.paintFormXObjectBegin: stack.push(gs); gs = { ...gs, ctm: compose(matrix([args[0]]), gs.ctm) }; break
      case OPS.restore: case OPS.paintFormXObjectEnd: gs = stack.pop() ?? gs; break
      case OPS.transform: gs = { ...gs, ctm: compose(matrix(args), gs.ctm) }; break
      case OPS.beginText: tm = line = IDENTITY; break
      case OPS.setFont: gs = { ...gs, size: second }; break
      case OPS.setGState:
        for (const [key, value] of (args[0] ?? []) as [string, unknown][]) if (key === 'Font') gs = { ...gs, size: (value as [string, number])[1] }
        break
      case OPS.setCharSpacing: gs = { ...gs, Tc: first }; break
      case OPS.setWordSpacing: gs = { ...gs, Tw: first }; break
      case OPS.setHScale: gs = { ...gs, Th: first / 100 }; break
      case OPS.setLeading: gs = { ...gs, TL: first }; break
      case OPS.setTextRise: gs = { ...gs, rise: first }; break
      case OPS.moveText: move(first, second); break
      case OPS.setLeadingMoveText: gs = { ...gs, TL: -second }; move(first, second); break
      case OPS.setTextMatrix: tm = line = matrix(args); break
      case OPS.nextLine: move(0, -gs.TL); break
      case OPS.showText:
        for (const glyph of args[0] as (FontGlyph | number)[]) {
          if (typeof glyph === 'number') { tm = compose(translate(-glyph * gs.size / 1000 * gs.Th, 0), tm); continue }
          const at = compose(tm, gs.ctm), width = (glyph.width ?? NaN) * gs.size / 1000, text = normalize(glyph.unicode ?? '')
          // PDF.js leaves invisible format marks (a soft hyphen, drawn or not) out of the text.
          if (text.trim() && !/^\p{Cf}+$/u.test(text)) glyphs.push({ text, start: map(at, 0, gs.rise), end: map(at, width * gs.Th, gs.rise) })
          tm = compose(translate((width + gs.Tc + (glyph.isSpace ? gs.Tw : 0)) * gs.Th, 0), tm)
        }
        break
    }
  })
  return glyphs
}

/** Points this close are the same place, in user space units. */
const SAME = 0.02
const cell = (value: number) => Math.floor(value)

/** Where an item was really drawn: `starts`, per character, and `width` in user space units along its line, from `x`, `y`. */
export interface ItemPlaces { x: number; y: number; width: number; starts: number[] }

/** For each item of `content` (as normalized by PDF.js) where it was drawn, or undefined where its text does not agree with
 *  the glyphs (right-to-left text, vertical writing). PDF.js itself loses its place after a character it leaves out or takes
 *  for one without width; then the item is found as the text drawn next after the one before it, and the drawn place counts. */
export function glyphPlaces(content: TextContent, list: OperatorList, OPS: Operators, normalize: (text: string) => string): (ItemPlaces | undefined)[] {
  const glyphs = drawnGlyphs(list, OPS, normalize), starts = new Map<string, number[]>()
  glyphs.forEach(({ start: [x, y] }, index) => {
    const key = `${cell(x)} ${cell(y)}`, there = starts.get(key)
    if (there) there.push(index); else starts.set(key, [index])
  })
  const startingAt = (x: number, y: number) => [...new Set([-SAME, SAME].flatMap(dx => [-SAME, SAME].map(dy => `${cell(x + dx)} ${cell(y + dy)}`)))]
    .flatMap(key => starts.get(key) ?? []).filter(index => Math.abs(glyphs[index].start[0] - x) <= SAME && Math.abs(glyphs[index].start[1] - y) <= SAME)
  let next: number | undefined = 0
  return content.items.map(entry => {
    if (!('str' in entry) || !entry.str.trim()) return undefined
    const item = entry as TextItem, [a, b, , , x, y] = item.transform as number[]
    const found = content.styles[item.fontName]?.vertical ? undefined
      : [...new Set([...startingAt(x, y), ...(next === undefined ? [] : [next])])].map(index => follow(item.str, glyphs, index, [a, b], item.width)).filter(places => !!places)
    const agrees = ({ places: { width } }: { places: ItemPlaces }) => Math.abs(width - item.width) <= SAME
    const best = found?.find(agrees) ?? found?.[0]
    next = best?.next
    return best?.places
  })
}

function follow(text: string, glyphs: readonly DrawnGlyph[], index: number, [a, b]: Point, measured: number): { places: ItemPlaces; next: number } | undefined {
  const length = Math.hypot(a, b), origin = glyphs[index]?.start
  if (!(length > 0) || !origin) return undefined
  const along = ([x, y]: Point) => ((x - origin[0]) * a + (y - origin[1]) * b) / length
  const across = ([x, y]: Point) => Math.abs((y - origin[1]) * a - (x - origin[0]) * b) / length
  const places: number[] = []
  let end = 0
  for (let at = 0; at < text.length;) {
    if (/\s/u.test(text[at])) { places.push(end); at++; continue }
    const glyph = glyphs[index++]
    if (!glyph || !text.startsWith(glyph.text, at) || across(glyph.start) > length) return undefined
    const start = along(glyph.start), stop = along(glyph.end)
    // Text that jumps back is not read in a row: which character lies where is then not one share per character.
    if (!Number.isFinite(start) || !Number.isFinite(stop) || stop < start || places.length && start < places[places.length - 1]) return undefined
    for (let n = 0; n < glyph.text.length; n++) places.push(start + (stop - start) * n / glyph.text.length)
    at += glyph.text.length
    end = Math.max(end, stop)
  }
  // A space at the end is drawn by no glyph here; PDF.js counted it.
  const width = /\s$/u.test(text) ? Math.max(end, measured) : end
  if (!(width > 0)) return undefined
  return { places: { x: origin[0], y: origin[1], width, starts: [...places.map(place => Math.min(1, Math.max(0, place / width))), 1] }, next: index }
}
