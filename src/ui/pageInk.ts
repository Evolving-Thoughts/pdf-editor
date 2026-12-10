import type { ScreenRect } from '../core/rects'



/** Darker than this (0–255, per channel average) counts as ink: text, form lines, drawings. */
const INK = 150
/** Single dark pixels (antialiasing, specks) do not make a spot unusable. */
const INK_PIXELS = 3

/**
 * Whether the drawn page shows ink inside `spot` (CSS pixels relative to the page). Reads the page's own canvas, so form lines
 * and drawings count, which the text layer does not know (T26.10). Unreadable canvases count as free.
 */
export function pageInk(canvas: HTMLCanvasElement | null): (spot: ScreenRect) => boolean {
  const context = canvas?.getContext('2d', { willReadFrequently: true })
  if (!canvas || !context || !canvas.clientWidth) return () => false
  const scale = canvas.width / canvas.clientWidth
  const seen = new Map<string, boolean>()
  return spot => {
    const left = Math.max(0, Math.floor(spot.left * scale)), top = Math.max(0, Math.floor(spot.top * scale))
    const right = Math.min(canvas.width, Math.ceil(spot.right * scale)), bottom = Math.min(canvas.height, Math.ceil(spot.bottom * scale))
    if (right <= left || bottom <= top) return false
    const key = `${left},${top},${right},${bottom}`
    const known = seen.get(key)
    if (known !== undefined) return known
    let dark = 0
    try {
      const { data } = context.getImageData(left, top, right - left, bottom - top)
      for (let i = 0; i < data.length && dark < INK_PIXELS; i += 4) if (data[i + 3] > 128 && data[i] + data[i + 1] + data[i + 2] < INK * 3) dark++
    } catch {
      dark = 0
    }
    seen.set(key, dark >= INK_PIXELS)
    return dark >= INK_PIXELS
  }
}
