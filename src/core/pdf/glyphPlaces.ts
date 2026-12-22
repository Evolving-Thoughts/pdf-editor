// Where each character of a PDF.js text item really starts. PDF.js gives an item's text and whole width only; the widths inside
// it had to be estimated with another font, and a redaction then took the first or last letter of the word beside it along.
// The page's operator list holds every drawn glyph with its own width: replayed here and matched to the items. An item that does
// not match keeps its estimate. Free of browser APIs, like pageText.ts.
import type { PDFPageProxy, TextContent, TextItem } from 'pdfjs-dist/types/src/display/api'
import { compose, IDENTITY, map, translate, type Matrix, type Point } from '../redaction/removeGeometry'

interface OperatorList { fnArray: readonly number[]; argsArray: readonly unknown[] }
type Operators = Readonly<Record<'save' | 'restore' | 'transform' | 'paintFormXObjectBegin' | 'paintFormXObjectEnd' | 'beginText' | 'setFont' | 'setGState' | 'setCharSpacing' | 'setWordSpacing'
  | 'setHScale' | 'setLeading' | 'setTextRise' | 'moveText' | 'setLeadingMoveText' | 'setTextMatrix' | 'nextLine' | 'showText', number>>
/** `sides`: of a character written downwards, how far it is drawn left and right of its line, in font sizes. */
interface DrawnGlyph { text: string; start: Point; end: Point; sides?: readonly [number, number] }
/** `operatorListId`: the drawing of a Type 3 glyph; its width counts in units of the font's own matrix. `vmetric`: in a font that
 *  writes downwards the advance (negative) and where the glyph's own origin lies, as seen from the top centre. */
interface FontGlyph { unicode?: string; width?: number; vmetric?: readonly [number, number, number]; isSpace?: boolean; operatorListId?: unknown }
interface State { ctm: Matrix; font: string; size: number; Tc: number; Tw: number; Th: number; TL: number; rise: number }

/** Where a font that writes downwards has the origin of a glyph below its top, unless it says otherwise (ISO 32000, DW2). */
const USUAL_TOP = 880
/** What PDF.js looks at to leave a character out of the text (its SpecialCharRegExp): white space, or a character that ends in
 *  an invisible format mark (a soft hyphen, drawn or not) with no accent before it. */
const SPECIAL = /^(\s)|(\p{Mn})|(\p{Cf})$/u
const leftOut = (unicode: string) => { const found = SPECIAL.exec(unicode); return !unicode.trim() || !!(found?.[1] ?? found?.[3]) }

/** Every glyph the page draws, in drawing order, in user space. Spacing counts to the gap after a glyph, not to the glyph. */
function drawnGlyphs(list: OperatorList, OPS: Operators, normalize: (text: string) => string, unitOf: (font: string) => number, vertical: (font: string) => boolean): DrawnGlyph[] {
  const glyphs: DrawnGlyph[] = [], stack: State[] = []
  let gs: State = { ctm: IDENTITY, font: '', size: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, rise: 0 }, tm: Matrix = IDENTITY, line: Matrix = IDENTITY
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
      case OPS.setFont: gs = { ...gs, font: args[0] as string, size: second }; break
      case OPS.setGState:
        for (const [key, value] of (args[0] ?? []) as [string, unknown][]) if (key === 'Font') gs = { ...gs, font: (value as [string, number])[0], size: (value as [string, number])[1] }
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
          if (vertical(gs.font)) {
            if (typeof glyph === 'number') { tm = compose(translate(0, -glyph * gs.size / 1000), tm); continue }
            const at = compose(tm, gs.ctm), em = gs.size * .001, [advance, middle, top] = glyph.vmetric ?? [NaN, NaN, NaN], text = normalize(glyph.unicode ?? '')
            const from = gs.rise + (USUAL_TOP - top) * em
            if (text.trim() && !leftOut(glyph.unicode ?? '')) glyphs.push({ text, start: map(at, 0, from), end: map(at, 0, from + Math.min(advance, -1000) * em), sides: [-middle / 1000, ((glyph.width ?? 1000) - middle) / 1000] })
            tm = compose(translate(0, advance * em + gs.Tc + (glyph.isSpace ? gs.Tw : 0)), tm)
            continue
          }
          if (typeof glyph === 'number') { tm = compose(translate(-glyph * gs.size / 1000 * gs.Th, 0), tm); continue }
          const at = compose(tm, gs.ctm), width = (glyph.width ?? NaN) * gs.size * (glyph.operatorListId == null ? .001 : unitOf(gs.font)), text = normalize(glyph.unicode ?? '')
          if (text.trim() && !leftOut(glyph.unicode ?? '')) glyphs.push({ text, start: map(at, 0, gs.rise), end: map(at, width * gs.Th, gs.rise) })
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

/** Where an item was really drawn: `starts`, per character, and `width` in user space units along its line, from `x`, `y`.
 *  `spans` instead (start and end per character) where the characters are not drawn one after the other as they are read:
 *  right-to-left text, letters set back, characters written downwards that stand closer than they are high.
 *  `sides`: how far characters written downwards reach left and right of their line, in font sizes.
 *  `unsure`: the text does not agree with the glyphs. Each character then takes the whole line: every glyph on it that no other
 *  item claims, and the place PDF.js gives. An area over it covers too much rather than the wrong letters.
 *  `flipped`: a Type 3 font drawn upside down in its own units; its characters may lie on either side of the baseline. */
export interface ItemPlaces { x: number; y: number; width: number; starts?: number[]; spans?: [number, number][]; sides?: readonly [number, number]; unsure?: boolean; flipped?: boolean }

/** Where each item of `content` was drawn, read from the page itself. */
export async function placesOnPage(page: PDFPageProxy, content: TextContent, OPS: Operators, normalize: (text: string) => string, annotationMode: number) {
  const list = await page.getOperatorList({ annotationMode }) as OperatorList, units = new Map<string, number>(), columns = new Map<string, boolean>()
  const loaded = (name: string) => new Promise<{ fontMatrix?: number[]; vertical?: boolean } | null>(resolve => page.commonObjs.get(name, resolve))
  let font = ''
  for (const [index, fn] of list.fnArray.entries()) {
    const args = list.argsArray[index] as unknown[]
    if (fn === OPS.setFont) font = args[0] as string
    else if (fn === OPS.setGState) font = ((args[0] as [string, unknown][]).find(([key]) => key === 'Font')?.[1] as [string] | undefined)?.[0] ?? font
    else if (fn !== OPS.showText || !font) continue
    // The styles leave out a font that only moves the place the next text starts at.
    if (fn === OPS.showText && !content.styles[font] && !columns.has(font)) columns.set(font, !!(await loaded(font))?.vertical)
    if (fn === OPS.showText && !units.has(font) && (args[0] as (FontGlyph | number)[]).some(glyph => typeof glyph !== 'number' && glyph.operatorListId != null))
      units.set(font, (await loaded(font))?.fontMatrix?.[0] ?? NaN)
  }
  return glyphPlaces(content, list, OPS, normalize, name => units.get(name) ?? NaN, name => columns.get(name) ?? false)
}

/** For each item of `content` (as normalized by PDF.js) where it was drawn; undefined for white space. PDF.js itself loses its place after a character it leaves out or takes
 *  for one without width; then the item is found as the text drawn next after the one before it, and the drawn place counts. */
export function glyphPlaces(content: TextContent, list: OperatorList, OPS: Operators, normalize: (text: string) => string, unitOf: (font: string) => number = () => NaN, silent: (font: string) => boolean = () => false): (ItemPlaces | undefined)[] {
  const downwards = (font: string) => content.styles[font]?.vertical ?? silent(font)
  const glyphs = drawnGlyphs(list, OPS, normalize, unitOf, downwards), starts = new Map<string, number[]>()
  glyphs.forEach(({ start: [x, y] }, index) => {
    const key = `${cell(x)} ${cell(y)}`, there = starts.get(key)
    if (there) there.push(index); else starts.set(key, [index])
  })
  const startingAt = (x: number, y: number) => [...new Set([-SAME, SAME].flatMap(dx => [-SAME, SAME].map(dy => `${cell(x + dx)} ${cell(y + dy)}`)))]
    .flatMap(key => starts.get(key) ?? []).filter(index => Math.abs(glyphs[index].start[0] - x) <= SAME && Math.abs(glyphs[index].start[1] - y) <= SAME)
  const beginning = new Map<string, number[]>()
  glyphs.forEach(({ text: [letter] }, index) => { const there = beginning.get(letter); if (there) there.push(index); else beginning.set(letter, [index]) })
  let next: number | undefined = 0
  const claimed = new Set<number>()
  const found = content.items.map(entry => {
    if (!('str' in entry) || !entry.str.trim()) return undefined
    const item = entry as TextItem, [a, b, c, d, x, y] = item.transform as number[], down = downwards(item.fontName)
    const along: Point = down ? [-c, -d] : [a, b], length = down ? item.height : item.width
    const runs = [...new Set([...startingAt(x, y), ...(next === undefined ? [] : [next])])].map(index => follow(item.str, glyphs, index, along, length)).filter(places => !!places)
    const agrees = ({ places: { width } }: { places: ItemPlaces }) => Math.abs(width - length) <= SAME
    const best = runs.find(agrees) ?? runs[0]
    // The thread is kept past an item whose letters are the next ones drawn, only not one after the other in a row.
    const whole = best ?? (next === undefined ? undefined : stretch(item.str, glyphs, next, along)) ?? onlyRun(item.str, glyphs, beginning, along, length)
    next = whole?.next
    if (whole?.places) for (let index = whole.first; index < whole.next; index++) claimed.add(index)
    return whole?.places
  })
  const unclaimed = glyphs.filter((_, index) => !claimed.has(index))
  return content.items.map((entry, n) => {
    if (!('str' in entry) || !entry.str.trim()) return undefined
    const item = entry as TextItem, [a, b, c, d] = item.transform as number[], places = found[n] ?? wholeLine(item, downwards(item.fontName), unclaimed)
    return a * d - b * c < 0 && Number.isFinite(unitOf(item.fontName)) ? { ...places, flipped: true } : places
  })
}

/** The one place on the page where the glyphs read like the item: PDF.js leaves out letters beside the page and loses its place. */
function onlyRun(text: string, glyphs: readonly DrawnGlyph[], beginning: ReadonlyMap<string, readonly number[]>, along: Point, measured: number) {
  let only: ReturnType<typeof follow>
  const letters = text.replace(/\s/gu, '')
  // Most places differ after a few letters; a page full of such items would take minutes otherwise.
  const reads = (index: number) => { for (let at = 0; at < letters.length;) { const glyph = glyphs[index++]; if (!glyph || !letters.startsWith(glyph.text, at)) return false; at += glyph.text.length } return true }
  for (const index of beginning.get([...text.trimStart()][0]) ?? []) {
    const run = reads(index) ? follow(text, glyphs, index, along, measured) : undefined
    if (run && only) return undefined
    only ??= run
  }
  return only
}

/** Everything on the line of an item whose own glyphs are not known. */
function wholeLine(item: TextItem, down: boolean, glyphs: readonly DrawnGlyph[]): ItemPlaces {
  const [a, b, c, d, x, y] = item.transform as number[], [ax, ay]: Point = down ? [-c, -d] : [a, b], length = Math.hypot(ax, ay) || 1
  const along = ([px, py]: Point) => ((px - x) * ax + (py - y) * ay) / length
  const own: DrawnGlyph[] = [], reach = length * length / 2
  for (const glyph of glyphs) { const { start } = glyph; if (Math.abs((start[1] - y) * ax - (start[0] - x) * ay) <= reach) own.push(glyph) }
  const ends = [0, down ? item.height : item.width, ...own.flatMap(({ start, end }) => [along(start), along(end)])].filter(Number.isFinite)
  const low = Math.min(...ends), width = Math.max(...ends) - low, sides = sidesOf(own)
  return { x: x + low * ax / length, y: y + low * ay / length, width, unsure: true, spans: Array.from({ length: item.str.length }, (): [number, number] => [0, 1]), ...(sides ? { sides } : {}) }
}

/** The stretch the next glyphs take when they are the item's characters in any order. */
function stretch(text: string, glyphs: readonly DrawnGlyph[], from: number, [a, b]: Point): { places: ItemPlaces | undefined; first: number; next: number } | undefined {
  const wanted = [...text.replace(/\s/gu, '')].sort().join(''), length = Math.hypot(a, b)
  let next = from, drawn = ''
  while (next < glyphs.length && drawn.length < wanted.length) drawn += glyphs[next++].text
  if ([...drawn].sort().join('') !== wanted) return undefined
  const own = glyphs.slice(from, next), origin = own[0]?.start
  if (!origin || !(length > 0)) return { places: undefined, first: from, next }
  const along = own.flatMap(({ start, end }) => [start, end]).map(([x, y]) => ((x - origin[0]) * a + (y - origin[1]) * b) / length)
  const low = Math.min(...along), width = Math.max(...along) - low
  const sides = sidesOf(own)
  const straight = own.every(({ start: [x, y] }) => Math.abs((y - origin[1]) * a - (x - origin[0]) * b) / length <= length)
  if (!straight || !(width > 0)) return { places: undefined, first: from, next }
  const shares = own.map((_, n): [number, number] => [(Math.min(along[2 * n], along[2 * n + 1]) - low) / width, (Math.max(along[2 * n], along[2 * n + 1]) - low) / width])
  return { places: { x: origin[0] + low * a / length, y: origin[1] + low * b / length, width, spans: wordSpans(text, own.map(glyph => glyph.text), shares), ...(sides ? { sides } : {}) }, first: from, next }
}

/** Finds each word among the glyphs, forwards or backwards, the longest first. One that could be in several places takes all of
 *  them, one that is in none the whole stretch: an area then covers too much rather than the wrong letters. */
function wordSpans(text: string, glyphs: readonly string[], shares: readonly [number, number][]): [number, number][] {
  const spans = Array.from({ length: text.length }, (): [number, number] => [0, 1]), used = new Set<number>()
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+|[^\s]/gu)].sort((one, other) => other[0].length - one[0].length)
  for (const { 0: word, index: at } of words) {
    const found: { glyph: number; from: number; to: number }[][] = []
    for (let first = 0; first < glyphs.length; first++) for (const step of glyphs[first] === word ? [1] : [1, -1]) {
      const run: { glyph: number; from: number; to: number }[] = []
      let done = 0
      for (let n = first; done < word.length && glyphs[n] !== undefined && !used.has(n) && word.startsWith(glyphs[n], done); n += step) {
        run.push({ glyph: n, from: done, to: done + glyphs[n].length })
        done += glyphs[n].length
      }
      if (done === word.length) found.push(run)
    }
    if (found.length === 1) for (const { glyph, from, to } of found[0]) { used.add(glyph); spans.fill(shares[glyph], at + from, at + to) }
    else if (found.length) {
      const all = found.flat().map(({ glyph }) => shares[glyph])
      spans.fill([Math.min(...all.map(([start]) => start)), Math.max(...all.map(([, end]) => end))], at, at + word.length)
    }
  }
  return spans
}

/** Never less than the usual half a font size on either side. */
function sidesOf(glyphs: readonly DrawnGlyph[]): readonly [number, number] | undefined {
  const known = glyphs.flatMap(({ sides }) => sides ? [sides] : [])
  return known.length ? [Math.min(-.5, ...known.map(([left]) => left)), Math.max(.5, ...known.map(([, right]) => right))] : undefined
}

function follow(text: string, glyphs: readonly DrawnGlyph[], index: number, [a, b]: Point, measured: number): { places: ItemPlaces; first: number; next: number } | undefined {
  const length = Math.hypot(a, b), origin = glyphs[index]?.start
  if (!(length > 0) || !origin) return undefined
  const along = ([x, y]: Point) => ((x - origin[0]) * a + (y - origin[1]) * b) / length
  const across = ([x, y]: Point) => Math.abs((y - origin[1]) * a - (x - origin[0]) * b) / length
  const places: number[] = [], ends: number[] = [], first = index
  let end = 0
  for (let at = 0; at < text.length;) {
    if (/\s/u.test(text[at])) { places.push(end); ends.push(end); at++; continue }
    const glyph = glyphs[index++]
    if (!glyph || !text.startsWith(glyph.text, at) || across(glyph.start) > length) return undefined
    const start = along(glyph.start), stop = along(glyph.end)
    // Text that jumps back is not read in a row: which character lies where is then not one share per character.
    if (!Number.isFinite(start) || !Number.isFinite(stop) || stop < start || places.length && start < places[places.length - 1]) return undefined
    for (let n = 0; n < glyph.text.length; n++) { places.push(start + (stop - start) * n / glyph.text.length); ends.push(stop) }
    at += glyph.text.length
    end = Math.max(end, stop)
  }
  // A space at the end is drawn by no glyph here; PDF.js counted it.
  const width = /\s$/u.test(text) ? Math.max(end, measured) : end
  if (!(width > 0)) return undefined
  const share = (place: number) => Math.min(1, Math.max(0, place / width)), sides = sidesOf(glyphs.slice(first, index))
  return { places: { x: origin[0], y: origin[1], width, starts: [...places.map(share), 1], ...(sides ? { sides, spans: places.map((place, n): [number, number] => [share(place), share(ends[n])]) } : {}) }, first, next: index }
}
