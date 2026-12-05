// Touch targets on the page (T25.4): paragraph hits in „Text ändern“ and the handles of a selected textbox.
// Units are the caller's (page units or screen pixels), y downwards.
import type { Rect } from './pageMargin'

/** How far a line's target reaches above and below the line. */
export interface Reach { up: number; down: number }

const sharesWidth = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right

/** Each line's target grows to `min` high, but only up to halfway to the nearest line above or below that shares some width
 * (so no target ever takes a tap meant for a neighbour) and never off the page. What one side cannot take, the other takes. */
export function touchReach(lines: readonly Rect[], min: number, page: { top: number; bottom: number }): Reach[] {
  return lines.map(line => {
    let above = line.top - page.top, below = page.bottom - line.bottom
    for (const other of lines) {
      if (other === line || !sharesWidth(line, other)) continue
      if (other.bottom <= line.top) above = Math.min(above, (line.top - other.bottom) / 2)
      else if (other.top >= line.bottom) below = Math.min(below, (other.top - line.bottom) / 2)
      // Boxes that overlap (tight leading): neither grows towards the other.
      else if (other.top + other.bottom < line.top + line.bottom) above = 0
      else if (other.top + other.bottom > line.top + line.bottom) below = 0
    }
    const missing = Math.max(0, min - (line.bottom - line.top))
    const half = missing / 2
    let up = Math.min(Math.max(0, above), half)
    const down = Math.min(Math.max(0, below), missing - up)
    up = Math.min(Math.max(0, above), missing - down)
    return { up, down }
  })
}

/** Where a handle of a selected textbox stands: beside the box (grip left, rotation right), below or above its corner. */
export type HandleSide = 'beside' | 'below' | 'above'

const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** The first side whose handle touches no text: beside, else below (the settings bar usually stands above), else above;
 * with text everywhere it stays beside. A form label left of the box therefore stays readable. */
export function handlePlaces(box: Rect, text: readonly Rect[], handle: { size: number; gap: number }): { grip: HandleSide; rotate: HandleSide } {
  const { size, gap } = handle
  const free = (spot: Rect) => !text.some(glyph => overlaps(spot, glyph))
  const first = (spots: Record<HandleSide, Rect>) => (['beside', 'below', 'above'] as const).find(side => free(spots[side])) ?? 'beside'
  const below = box.bottom + gap, above = box.top - gap - size
  const atLeft = box.left - size / 2, atRight = box.right - size / 2
  return {
    grip: first({
      beside: { left: box.left - gap - size, top: box.top, right: box.left - gap, bottom: box.top + size },
      below: { left: atLeft, top: below, right: atLeft + size, bottom: below + size },
      above: { left: atLeft, top: above, right: atLeft + size, bottom: above + size },
    }),
    rotate: first({
      beside: { left: box.right + gap, top: box.top, right: box.right + gap + size, bottom: box.top + size },
      below: { left: atRight, top: below, right: atRight + size, bottom: below + size },
      above: { left: atRight, top: above, right: atRight + size, bottom: above + size },
    }),
  }
}
