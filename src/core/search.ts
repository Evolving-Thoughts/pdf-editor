/** Search geometry is in displayed page points, with a top-left origin. */
import type { StandardFont } from './textboxes'
export interface SearchPoint {
  x: number
  y: number
}
export interface SearchFragment {
  text: string
  /** The glyphs drawn for it were not found: each character takes everything on its line that may be it. */
  unplaced?: boolean
  quad: SearchPoint[]
  breakAfter?: boolean
  clips?: SearchPoint[][]
  advances?: number[]
  /** Start and end of each character along the quad, where they are not drawn in reading order; goes before `advances`. */
  spans?: [number, number][]
  /** Font size in page points, where the PDF says it. */
  size?: number
  /** Where the baseline lies, as a share of the quad's height from its top (the font's ascent over ascent and descent). */
  baseline?: number
  /** The nearest of the three fonts a new textbox can take, where the PDF names a family. */
  font?: StandardFont
  /** Ranges of `text` (start, end in UTF-16 units) that one drawn glyph shows: a ligature („ﬁ“ read as „fi“, Codex r4 3). */
  ligatures?: [number, number][]
}
export interface SearchGroup {
  pageIndex: number
  fragments: SearchFragment[]
  /** Text of a textbox on the foil, not of the PDF page. */
  textbox?: boolean
}
export interface SearchHit {
  pageIndex: number
  polygons: SearchPoint[][]
  textbox?: boolean
  /** The hit is part of a longer word, like „miete“ in „Vermietet“. */
  inWord?: boolean
}
interface SearchOptions {
  /** „Nur ganze Wörter“: hits inside a longer word are left out. */
  wholeWords?: boolean
}

const WORD_CHAR = /[\p{L}\p{N}]/u
/** Between two items without whitespace, a gap wider than this share of the line height separates words. */
export const WORD_GAP = 0.15

/** Where an item starts at a visible distance from the one before it: a word boundary although no space is in the text. */
export function gapBefore(previous: SearchFragment, next: SearchFragment): boolean {
  const [, tr] = previous.quad, [tl, , , bl] = next.quad
  const height = Math.hypot(bl.x - tl.x, bl.y - tl.y)
  return Math.hypot(tl.x - tr.x, tl.y - tr.y) > height * WORD_GAP
}

/** Hyphen, soft hyphen, Unicode hyphen and non-breaking hyphen. */
export const HYPHEN = /^[-­‐‑]$/u
/** A word divided at the end of a line, like „Miet-“ ⏎ „vertrag“: a letter, a hyphen, the line break, a small letter. */
const dividedAt = (text: string, i: number) =>
  HYPHEN.test(text[i]) && text[i + 1] === '\n' && /\p{L}/u.test(text[i - 1] ?? '') && /\p{Ll}/u.test(text[i + 2] ?? '')

function normalize(text: string) {
  let value = ''
  const offsets: number[] = []
  for (let i = 0; i < text.length;) {
    if (dividedAt(text, i)) { i += 2; continue }
    const char = String.fromCodePoint(text.codePointAt(i)!)
    const folded = /\s/u.test(char) ? ' ' : char.toLocaleLowerCase('de')
    if (!(folded === ' ' && value.endsWith(' '))) {
      value += folded
      for (let n = 0; n < folded.length; n++) offsets.push(i)
    }
    i += char.length
  }
  offsets.push(text.length)
  return { value, offsets }
}
function lerp(a: SearchPoint, b: SearchPoint, t: number): SearchPoint {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}
export function fragmentRange(
  fragment: SearchFragment,
  from: number,
  to: number,
) {
  const [tl, tr, br, bl] = fragment.quad
  // Spaces are drawn by no glyph: they take no place among characters out of order.
  const out = fragment.spans?.slice(from, to).filter((_, i) => !/\s/u.test(fragment.text[from + i]))
  const start = out ? Math.min(1, ...out.map(span => span[0])) : fragment.advances?.[from] ?? from / fragment.text.length,
    end = out ? Math.max(start, ...out.map(span => span[1])) : fragment.advances?.[to] ?? to / fragment.text.length
  return [
    lerp(tl, tr, start),
    lerp(tl, tr, end),
    lerp(bl, br, end),
    lerp(bl, br, start),
  ]
}
/** Literal, case-insensitive search. Whitespace may span PDF text items/lines.
 * Separate groups prevent matches crossing independent textboxes or pages. */
export function searchDocument(
  groups: SearchGroup[],
  query: string,
  options: SearchOptions = {},
): SearchHit[] {
  const needle = normalize(query.trim()).value
  if (!needle) return []
  const hits: SearchHit[] = []
  for (const group of groups) {
    let text = ''
    const boundaries = new Set<number>()
    const spans = group.fragments.map((fragment, index) => {
      const start = text.length
      const previous = group.fragments[index - 1]
      if (previous && !previous.breakAfter && previous.text.length && fragment.text.length && gapBefore(previous, fragment)) boundaries.add(start)
      text += fragment.text
      const end = text.length
      if (fragment.breakAfter) text += '\n'
      return { fragment, start, end }
    })
    const folded = normalize(text)
    let spanCursor = 0
    for (
      let at = folded.value.indexOf(needle);
      at !== -1;
      at = folded.value.indexOf(needle, at + needle.length)
    ) {
      const start = folded.offsets[at],
        end =
          folded.offsets[at + needle.length - 1] +
          String.fromCodePoint(
            text.codePointAt(folded.offsets[at + needle.length - 1])!,
          ).length
      const joinsBefore = WORD_CHAR.test(needle[0]) && WORD_CHAR.test(folded.value[at - 1] ?? '') && !boundaries.has(start)
      const joinsAfter = WORD_CHAR.test(needle[needle.length - 1]) && WORD_CHAR.test(folded.value[at + needle.length] ?? '') && !boundaries.has(end)
      const inWord = joinsBefore || joinsAfter
      if (inWord && options.wholeWords) continue
      while (spanCursor < spans.length && spans[spanCursor].end <= start)
        spanCursor++
      const visiblePolygons: SearchPoint[][] = []
      for (let i = spanCursor; i < spans.length && spans[i].start < end; i++) {
        const span = spans[i]
        if (!span.fragment.text.length) continue
        const polygon = fragmentRange(
          span.fragment,
          Math.max(0, start - span.start),
          Math.min(span.fragment.text.length, end - span.start),
        )
        const visible = (span.fragment.clips ?? []).reduce(
          (points, clip) => clipPolygon(points, clip),
          polygon,
        )
        if (visible.length > 2) visiblePolygons.push(visible)
      }
      if (visiblePolygons.length)
        hits.push({ pageIndex: group.pageIndex, polygons: visiblePolygons, ...(group.textbox ? { textbox: true } : {}), ...(inWord ? { inWord: true } : {}) })
    }
  }
  return hits.sort((a, b) => a.pageIndex - b.pageIndex)
}

/** Convex clipping, used by page crops and the editor's captured overlay clips. */
function clipPolygon(
  subject: SearchPoint[],
  clip: SearchPoint[],
): SearchPoint[] {
  const area = clip.reduce(
    (sum, p, i) =>
      sum +
      p.x * clip[(i + 1) % clip.length].y -
      clip[(i + 1) % clip.length].x * p.y,
    0,
  )
  let output = subject
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i],
      b = clip[(i + 1) % clip.length],
      input = output
    output = []
    const cross = (p: SearchPoint) =>
      (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
    const inside = (p: SearchPoint) => cross(p) * (area >= 0 ? 1 : -1) >= -1e-8
    for (let j = 0; j < input.length; j++) {
      const p = input[j],
        q = input[(j + input.length - 1) % input.length],
        pIn = inside(p),
        qIn = inside(q)
      if (pIn !== qIn) {
        const t = cross(q) / (cross(q) - cross(p))
        output.push(lerp(q, p, t))
      }
      if (pIn) output.push(p)
    }
  }
  return output
}
export function visibleFragments(
  fragments: SearchFragment[],
  size: { width: number; height: number },
  clips: SearchPoint[][] = [],
): SearchFragment[] {
  const bounds = [
    { x: 0, y: 0 },
    { x: size.width, y: 0 },
    { x: size.width, y: size.height },
    { x: 0, y: size.height },
  ]
  return fragments.flatMap((fragment) => {
    if (!fragment.text.length) return []
    const allClips = [bounds, ...clips]
    // Do not break ordinary items into glyphs unless clipping actually matters.
    const fullyInside = allClips.every((clip) => {
      const clipped = clipPolygon(fragment.quad, clip)
      return (
        clipped.length === 4 &&
        fragment.quad.every((p) =>
          clipped.some(
            (q) => Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6,
          ),
        )
      )
    })
    if (fullyInside) return [fragment]
    const result: SearchFragment[] = []
    for (let i = 0; i < fragment.text.length;) {
      const char = String.fromCodePoint(fragment.text.codePointAt(i)!),
        quad = fragmentRange(fragment, i, i + char.length)
      const polygon = allClips.reduce((p, clip) => clipPolygon(p, clip), quad)
      const area = Math.abs(
        polygon.reduce(
          (sum, p, j) =>
            sum +
            p.x * polygon[(j + 1) % polygon.length].y -
            polygon[(j + 1) % polygon.length].x * p.y,
          0,
        ),
      )
      // A barrier prevents a phrase from joining across hidden characters.
      result.push({
        text: area > 1e-6 ? char : '\0',
        quad,
        clips: allClips,
        breakAfter:
          i + char.length === fragment.text.length && fragment.breakAfter,
        ...(fragment.baseline !== undefined ? { baseline: fragment.baseline } : {}),
        // A letter one glyph drew with its neighbours stays one (Gemini r3 2).
        ...(fragment.ligatures?.some(([start, end]) => i >= start && i < end) ? { ligatures: [[0, char.length] as [number, number]] } : {}),
      })
      i += char.length
    }
    return result
  })
}
