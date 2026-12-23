// Where a page asks to be filled in (T39.4): lines with room above them, empty boxes and table cells, small squares to tick and
// runs of „____“ in the text, each with the caption beside it. Digital pages bring their drawn lines, scans a picture; both
// become one mask of lines on a grid, so the same rules read both. Text points throughout (origin top left, y down).
// Framework-free (ADR-004); suggestions, not certainties: the person checks them.
import type { FieldKind } from '../model'
import { otsu, type Gray } from '../scan/raster'
import { fieldNameFrom } from './fields'

export interface Rect { left: number; top: number; right: number; bottom: number }
interface Word extends Rect { text: string }
/** A line of the page in text points (y down), drawn `width` thick. */
export interface Line { x0: number; y0: number; x1: number; y1: number; width: number }

/** Lines on a grid: `scale` cells per point, origin top left. */
interface LineMask { width: number; height: number; scale: number; data: Uint8Array }

type SuggestionSource = 'line' | 'cell' | 'box' | 'comb' | 'fill'
export interface Suggestion { id: string; field: FieldKind; rect: Rect; label: string; name: string; source: SuggestionSource }

/** All sizes in points. */
const T = {
  /** A line one writes on is at least this long. */
  writeLine: 36,
  /** Lines shorter than this are not lines on a scan (letters have strokes too). */
  scanRun: 7,
  checkbox: { min: 5, max: 20, aspect: 1.45 },
  cell: { minWidth: 24, minHeight: 9, maxHeight: 60, lineUnder: 1.2 },
  /** Room a field over a line gets, and the least it needs. */
  lineField: { height: 18, least: 8 },
  /** How far a caption may stand from its field. */
  caption: { left: 220, gap: 14, below: 12, right: 24 },
  /** Words closer than this follow each other on a line. */
  wordGap: 16,
}

let counter = 0
const nextId = () => `fs-${(++counter).toString(36)}`

const width = (r: Rect) => r.right - r.left
const height = (r: Rect) => r.bottom - r.top
const area = (r: Rect) => Math.max(0, width(r)) * Math.max(0, height(r))
const overlapX = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
const overlapY = (a: Rect, b: Rect) => Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
const intersection = (a: Rect, b: Rect) => overlapX(a, b) * overlapY(a, b)
const centreIn = (w: Rect, r: Rect) => { const x = (w.left + w.right) / 2, y = (w.top + w.bottom) / 2; return x > r.left && x < r.right && y > r.top && y < r.bottom }

// ——— The mask ———

function emptyMask(size: { width: number; height: number }, scale: number): LineMask {
  const w = Math.ceil(size.width * scale), h = Math.ceil(size.height * scale)
  return { width: w, height: h, scale, data: new Uint8Array(w * h) }
}

/** Draws the axis-parallel lines into a mask; slanted ones are no form lines. */
export function maskFromLines(lines: readonly Line[], size: { width: number; height: number }, scale = 2): LineMask {
  const mask = emptyMask(size, scale)
  for (const line of lines) {
    const horizontal = Math.abs(line.y1 - line.y0) <= 0.5, vertical = Math.abs(line.x1 - line.x0) <= 0.5
    if (!horizontal && !vertical) continue
    const half = Math.max(0.5, (line.width * scale) / 2)
    const x0 = Math.min(line.x0, line.x1) * scale - (vertical ? half : 0), x1 = Math.max(line.x0, line.x1) * scale + (vertical ? half : 0)
    const y0 = Math.min(line.y0, line.y1) * scale - (horizontal ? half : 0), y1 = Math.max(line.y0, line.y1) * scale + (horizontal ? half : 0)
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(mask.height - 1, Math.ceil(y1)); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(mask.width - 1, Math.ceil(x1)); x++) mask.data[y * mask.width + x] = 1
  }
  return mask
}

/** The lines of a picture of the page: dark runs along a row or a column at least `scanRun` long, gaps of a pixel closed.
 *  `scale`: pixels per point of the picture. Letters are shorter than that and stay out. */
export function maskFromPicture(gray: Gray, scale: number): LineMask {
  const { width: w, height: h, data } = gray, threshold = Math.min(otsu(gray), 190)
  const dark = new Uint8Array(w * h)
  for (let i = 0; i < dark.length; i++) dark[i] = data[i] <= threshold ? 1 : 0
  const out = new Uint8Array(w * h), run = Math.max(3, Math.round(T.scanRun * scale)), bridge = Math.max(1, Math.round(scale * 0.6))
  // Along each row (then each column): dark runs, gaps up to `bridge` pixels closed (scans break thin lines), at least `run` long.
  // A line is thin: a run with dark on both sides a little further out is a row of letters or a filled area, no line.
  const reach = Math.max(2, Math.ceil(1.6 * scale))
  const thin = (line: number, count: number, from: number, to: number, at: (line: number, i: number) => number) => {
    const share = (other: number) => {
      if (other < 0 || other >= count) return 0
      let n = 0
      for (let k = from; k <= to; k++) n += dark[at(other, k)]
      return n / (to - from + 1)
    }
    return share(line - reach) < 0.35 || share(line + reach) < 0.35
  }
  const keepRuns = (count: number, length: number, at: (line: number, i: number) => number) => {
    for (let line = 0; line < count; line++) {
      let start = -1, last = -1
      const close = () => { if (start >= 0 && last - start + 1 >= run && thin(line, count, start, last, at)) for (let k = start; k <= last; k++) out[at(line, k)] = 1 }
      for (let i = 0; i < length; i++) {
        if (!dark[at(line, i)]) continue
        if (start >= 0 && i - last - 1 <= bridge) last = i
        else { close(); start = last = i }
      }
      close()
    }
  }
  keepRuns(h, w, (y, x) => y * w + x)
  keepRuns(w, h, (x, y) => y * w + x)
  return { width: w, height: h, scale, data: out }
}

/** Long horizontal lines of the mask: runs of a row, rows close together joined into one line. */
function horizontalLines(mask: LineMask, least = T.writeLine): Line[] {
  const { width: w, height: h, scale, data } = mask, run = least * scale, piece = Math.min(run, 8 * scale)
  const pieces: { y: number; x0: number; x1: number }[] = []
  for (let y = 0; y < h; y++) {
    let start = -1
    for (let x = 0; x <= w; x++) {
      const on = x < w && data[y * w + x]
      if (on && start < 0) start = x
      else if (!on && start >= 0) { if (x - start >= piece) pieces.push({ y, x0: start, x1: x }); start = -1 }
    }
  }
  // Rows close together that overlap or nearly touch are one line (thick lines, slightly slanted scans).
  const lines: { y0: number; y1: number; x0: number; x1: number }[] = []
  for (const piece of pieces.sort((p, q) => p.x0 - q.x0 || p.y - q.y)) {
    const same = lines.find(line => piece.y >= line.y0 - 3 && piece.y <= line.y1 + 3 && piece.x0 <= line.x1 + 4 * scale && piece.x1 >= line.x0)
    if (same) { same.y0 = Math.min(same.y0, piece.y); same.y1 = Math.max(same.y1, piece.y); same.x0 = Math.min(same.x0, piece.x0); same.x1 = Math.max(same.x1, piece.x1) }
    else lines.push({ y0: piece.y, y1: piece.y, x0: piece.x0, x1: piece.x1 })
  }
  return lines.filter(line => line.x1 - line.x0 >= run).map(line => ({ x0: line.x0 / scale, x1: line.x1 / scale, y0: (line.y0 + line.y1 + 1) / 2 / scale, y1: (line.y0 + line.y1 + 1) / 2 / scale, width: (line.y1 - line.y0 + 1) / scale }))
}

/** Closed spaces between lines (boxes, cells), as their inner rectangles; the space around everything is none. */
function enclosedRegions(mask: LineMask): Rect[] {
  const { width: w, height: h, scale, data } = mask
  const label = new Int32Array(w * h), queue = new Int32Array(w * h), regions: Rect[] = []
  let next = 0
  for (let start = 0; start < data.length; start++) {
    if (data[start] || label[start]) continue
    next++
    let head = 0, tail = 0, open = false, minX = w, minY = h, maxX = 0, maxY = 0
    queue[tail++] = start; label[start] = next
    while (head < tail) {
      const i = queue[head++], x = i % w, y = (i - x) / w
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) open = true
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      const visit = (j: number) => { if (!data[j] && !label[j]) { label[j] = next; queue[tail++] = j } }
      if (x > 0) visit(i - 1)
      if (x < w - 1) visit(i + 1)
      if (y > 0) visit(i - w)
      if (y < h - 1) visit(i + w)
    }
    if (!open) regions.push({ left: minX / scale, top: minY / scale, right: (maxX + 1) / scale, bottom: (maxY + 1) / scale })
  }
  return regions
}

// ——— Captions ———

/** Words of one line ending just before `x` (reading back from it): „Name:“, „Datum der Geburt“. */
function wordsBefore(words: readonly Word[], band: Rect, x: number): Word[] {
  const row = words.filter(word => word.right <= x + 2 && overlapY(word, band) > 0.4 * Math.min(height(word), height(band)) && x - word.right < T.caption.left)
    .sort((a, b) => b.right - a.right)
  const picked: Word[] = []
  let edge = x
  for (const word of row) {
    if (edge - word.right > (picked.length ? T.wordGap : T.caption.gap + 30)) break
    picked.push(word); edge = word.left
  }
  return picked.reverse()
}

function wordsAfter(words: readonly Word[], band: Rect, x: number): Word[] {
  const row = words.filter(word => word.left >= x - 2 && overlapY(word, band) > 0.4 * Math.min(height(word), height(band)))
    .sort((a, b) => a.left - b.left)
  const picked: Word[] = []
  let edge = x
  for (const word of row) {
    if (word.left - edge > (picked.length ? T.wordGap : T.caption.right)) break
    picked.push(word); edge = word.right
  }
  return picked
}

const text = (words: readonly Word[]) => words.map(word => word.text).join(' ').trim()
/** A caption worth a name has a letter in it. */
const named = (words: readonly Word[]) => /\p{L}/u.test(text(words))

// ——— The rules ———

interface PageInput {
  size: { width: number; height: number }
  mask: LineMask
  words: readonly Word[]
  /** Runs of „____“ or „....“ from the page text, with the baseline they stand on. */
  fills?: readonly (Rect & { baseline: number })[]
  /** Fields the page has already, native or set: nothing is suggested on them. */
  avoid?: readonly Rect[]
}

const isFillText = (value: string) => /^[_.…\s]+$/u.test(value)

/** Words with the fill marks taken out: „Name:______“ is the caption „Name:“, a word of only „____“ is no word. */
function captionWords(words: readonly Word[], fills: readonly Rect[]): Word[] {
  return words.flatMap(word => {
    if (isFillText(word.text)) return []
    const fill = fills.find(f => intersection(word, f) > 0.2 * area(word))
    if (!fill) return [word]
    const kept = word.text.replace(/[_…]+$|\.{3,}$/u, '').trim()
    return fill.left > word.left + 1 && kept ? [{ ...word, text: kept, right: Math.min(word.right, fill.left) }] : []
  })
}

function suggestion(field: FieldKind, rect: Rect, caption: readonly Word[], source: SuggestionSource): Suggestion {
  const label = text(caption)
  return { id: nextId(), field, rect, label, name: fieldNameFrom(label), source }
}

const innerRegions = (mask: LineMask, size: { width: number; height: number }) =>
  enclosedRegions(mask).filter(r => width(r) < size.width * 0.95 || height(r) < size.height * 0.95)

/** Drawn lines to write on (rule „line“): a horizontal line at least `writeLine` long that is not the top or bottom edge of a
 *  closed space (boxes, table cells, frames), not nearly as wide as the page (rules between sections), not under text that
 *  covers most of it (underlined text) and with room above it. `rect` is the space to write in, standing on the line. */
function lineRule(mask: LineMask, words: readonly Word[], regions: readonly Rect[], size: { width: number; height: number }) {
  const found: { rect: Rect; line: Line; caption: Word[] }[] = []
  for (const line of horizontalLines(mask)) {
    const span: Rect = { left: line.x0, right: line.x1, top: line.y0 - 1, bottom: line.y0 + 1 }
    const edge = regions.filter(r => Math.abs(r.bottom - line.y0) < 3 || Math.abs(r.top - line.y0) < 3).reduce((sum, r) => sum + overlapX(r, span), 0) > 0.5 * width(span)
    if (edge || width(span) > size.width * 0.9) continue
    const above = words.filter(word => overlapX(word, span) > 0 && word.bottom <= line.y0 + 2 && word.bottom > line.y0 - T.lineField.height)
    const covered = above.reduce((sum, word) => sum + overlapX(word, span), 0)
    let left = line.x0
    if (above.length) {
      // A caption may stand on the start of the line („Name: ______“ drawn as one line); text over the rest is underlined text.
      const start = above.filter(word => word.left < line.x0 + width(span) * 0.4).sort((a, b) => b.right - a.right)[0]
      if (covered > 0.5 * width(span) || !start || above.some(word => word.left > start.right + 2)) continue
      left = start.right + 2
    }
    const room = Math.min(T.lineField.height, line.y0 - roofAbove(mask, words, { left, right: line.x1, top: line.y0 - T.lineField.height, bottom: line.y0 - 1 }))
    if (room < T.lineField.least || line.x1 - left < T.writeLine * 0.6) continue
    const rect = { left, right: line.x1, top: line.y0 - room, bottom: line.y0 - Math.max(0.5, line.width / 2) }
    const before = wordsBefore(words, rect, left)
    const below = words.filter(word => overlapX(word, span) > 0.3 * width(word) && word.top >= line.y0 && word.top - line.y0 < T.caption.below)
    found.push({ rect, line, caption: named(before) ? before : below.length ? below : aboveCaption(words, rect) })
  }
  return found
}

/** The drawn lines of a page one writes on, by the same rule the field search uses for them (`lineRule`). */
export function writeLines({ size, mask, words, fills = [] }: Omit<PageInput, 'avoid'>): { rect: Rect; line: Line }[] {
  return lineRule(mask, captionWords(words, fills), innerRegions(mask, size), size).map(({ rect, line }) => ({ rect, line }))
}

/** Every suggestion of one page, best first; none overlaps another or a field the page has. */
export function suggestFields({ size, mask, words: allWords, fills = [], avoid = [] }: PageInput): Suggestion[] {
  const words = captionWords(allWords, fills)
  const out: Suggestion[] = []
  const regions = innerRegions(mask, size)
  const inside = (r: Rect) => words.filter(word => centreIn(word, r) || intersection(word, r) > 0.5 * area(word))

  // Small squares: boxes to tick; three or more side by side are boxes for single letters (a comb), one text field.
  const squares = regions.filter(r => {
    const w = width(r), h = height(r)
    return w >= T.checkbox.min && h >= T.checkbox.min && w <= T.checkbox.max && h <= T.checkbox.max && Math.max(w / h, h / w) <= T.checkbox.aspect && !inside(r).some(word => /[\p{L}\d]/u.test(word.text))
  })
  const used = new Set<Rect>()
  for (const square of [...squares].sort((a, b) => a.top - b.top || a.left - b.left)) {
    if (used.has(square)) continue
    const chain = [square]
    for (;;) {
      const last = chain[chain.length - 1]
      const next = squares.find(s => !used.has(s) && !chain.includes(s) && s.left > last.left && s.left - last.right < 3 && overlapY(s, last) > 0.7 * height(last))
      if (!next) break
      chain.push(next)
    }
    if (chain.length >= 3) {
      chain.forEach(s => used.add(s))
      const rect = { left: chain[0].left, top: Math.min(...chain.map(s => s.top)), right: chain[chain.length - 1].right, bottom: Math.max(...chain.map(s => s.bottom)) }
      out.push(suggestion('text', rect, wordsBefore(words, rect, rect.left).length ? wordsBefore(words, rect, rect.left) : aboveCaption(words, rect), 'comb'))
      continue
    }
    used.add(square)
    const after = wordsAfter(words, square, square.right)
    const caption = named(after) ? after : wordsBefore(words, square, square.left)
    out.push(suggestion('checkbox', grow(square, 0.5), caption, 'box'))
  }

  // Empty boxes and table cells: write in them. A caption inside (top or left) leaves the rest to write in.
  const cells = regions.filter(r => !used.has(r) && width(r) >= T.cell.minWidth && height(r) >= T.cell.minHeight && height(r) <= T.cell.maxHeight)
  for (const cell of cells) {
    const within = inside(cell)
    let rect: Rect | null = inset(cell, 1.5), caption: Word[]
    if (within.length) {
      rect = null
      if (!named(within)) continue // „800,00 €“, „1“: a value, no caption.
      const lowest = Math.max(...within.map(word => word.bottom)), rightmost = Math.max(...within.map(word => word.right))
      // Room for a line of its own under the caption; the padding under a value in a table of data is less.
      const line = Math.max(...within.map(height)) * T.cell.lineUnder
      if (cell.bottom - lowest >= Math.max(T.cell.minHeight, line) && lowest < cell.top + height(cell) * 0.55) rect = inset({ ...cell, top: lowest }, 1.5)
      else if (/:\s*$/u.test(text(within)) && cell.right - rightmost >= T.cell.minWidth + 6 && rightmost < cell.left + width(cell) * 0.6) rect = inset({ ...cell, left: rightmost + 2 }, 1.5)
      caption = within
    } else caption = cellCaption(cell, cells, inside, words)
    if (rect) out.push(suggestion('text', rect, caption, 'cell'))
  }

  // Lines to write on: long, not the edge of a box, not under text, with room above.
  for (const { rect, caption } of lineRule(mask, words, regions, size)) out.push(suggestion('text', rect, caption, 'line'))

  // Runs of „____“ in the text: the field stands on their baseline. Dots that lead to a page number are a table of contents.
  for (const fill of fills) {
    const band = { ...fill, top: fill.baseline - T.lineField.height, bottom: fill.baseline }
    if (words.some(word => word.left >= fill.right - 1 && word.left - fill.right < 12 && overlapY(word, fill) > 0.5 * height(fill))) continue
    const roof = roofAbove(mask, allWords.filter(word => !isFillText(word.text) && intersection(word, fill) < 0.2 * area(word)), band)
    const room = Math.min(T.lineField.height, fill.baseline - roof)
    if (room < T.lineField.least || width(fill) < 18) continue
    const rect = { left: fill.left, right: fill.right, top: fill.baseline - room, bottom: fill.baseline + 1 }
    out.push(suggestion('text', rect, wordsBefore(words, rect, fill.left + 1), 'fill'))
  }

  return dedupe(out, avoid)
}

const grow = (r: Rect, by: number): Rect => ({ left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by })
const inset = (r: Rect, by: number): Rect => grow(r, -Math.min(by, width(r) / 4, height(r) / 4))

/** How far up the free space over `band` reaches: to the nearest word or line above it. */
function roofAbove(mask: LineMask, words: readonly Word[], band: Rect): number {
  let roof = band.top
  for (const word of words) if (overlapX(word, band) > 0 && word.bottom > roof && word.bottom <= band.bottom + 1 && word.top < band.bottom) roof = Math.max(roof, word.bottom)
  const { scale, width: w, data } = mask
  const x0 = Math.max(0, Math.floor(band.left * scale) + 2), x1 = Math.min(w - 1, Math.ceil(band.right * scale) - 2)
  for (let y = Math.floor((band.bottom - 1) * scale); y >= Math.max(0, Math.ceil(roof * scale)); y--) {
    let hits = 0
    for (let x = x0; x <= x1; x++) hits += data[y * w + x]
    if (hits > (x1 - x0) * 0.3) { roof = Math.max(roof, (y + 1) / scale); break }
  }
  return roof
}

/** A caption just above-left of a field, where nothing stands before it. */
function aboveCaption(words: readonly Word[], rect: Rect): Word[] {
  const above = words.filter(word => word.bottom <= rect.top + 1 && rect.top - word.bottom < 10 && overlapX(word, { ...rect, left: rect.left - 4 }) > 0)
  if (!above.length) return []
  const top = Math.min(...above.map(word => word.top))
  return above.filter(word => word.top - top < 3).sort((a, b) => a.left - b.left)
}

/** The caption of an empty cell: its row's first cell with text, else its column's header above it. */
function cellCaption(cell: Rect, cells: readonly Rect[], inside: (r: Rect) => Word[], words: readonly Word[]): Word[] {
  const rowLeft = cells.filter(other => other !== cell && other.right <= cell.left + 2 && overlapY(other, cell) > 0.6 * height(cell)).sort((a, b) => b.right - a.right)
  for (const other of rowLeft) { const own = inside(other); if (named(own)) return own }
  let column = cell
  for (;;) {
    const up = cells.filter(other => Math.abs(other.bottom - column.top) < 4 && overlapX(other, column) > 0.6 * Math.min(width(other), width(column))).sort((a, b) => b.bottom - a.bottom)[0]
    if (!up) break
    const own = inside(up)
    if (named(own)) return own
    column = up
  }
  const before = wordsBefore(words, cell, cell.left)
  return named(before) ? before : aboveCaption(words, cell)
}

function dedupe(found: Suggestion[], avoid: readonly Rect[]): Suggestion[] {
  const kept: Suggestion[] = []
  for (const s of found) {
    if (area(s.rect) <= 0) continue
    const clashes = (r: Rect) => intersection(r, s.rect) > 0.3 * Math.min(area(r), area(s.rect))
    if (avoid.some(clashes) || kept.some(k => clashes(k.rect))) continue
    kept.push(s)
  }
  return kept.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)
}
