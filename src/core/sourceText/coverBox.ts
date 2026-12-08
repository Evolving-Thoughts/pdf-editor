/** „Als Textfeld darüberlegen“: the new text as an ordinary textbox over the
 * paragraph, on a field in the page colour that hides the old text on screen
 * and in the export. The old text stays in the PDF underneath. */
import { createId } from '../model'
import type { Overlay, OverlayFont, ShapeOverlay, Textbox } from '../model'
import { baseFontName } from './sourceTypes'
import type { PageRect } from '../rects'

export function paragraphFont(name: string): { font: OverlayFont; bold: boolean; italic: boolean } {
  const base = baseFontName(name)
  const font: OverlayFont = /courier|mono|consol/i.test(base) ? 'courier' : /times|serif|roman|garamond|georgia|minion|cambria|book/i.test(base) && !/sans/i.test(base) ? 'times' : 'helvetica'
  return { font, bold: /bold|black|heavy|semibold|demi/i.test(base), italic: /italic|oblique/i.test(base) }
}

export function hexColor(css: string): string | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(css)
  if (short) return `#${short.slice(1).map(c => c + c).join('')}`.toLowerCase()
  if (/^#[0-9a-f]{6}$/i.test(css)) return css.toLowerCase()
  const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(css)
  if (!rgb) return null
  return `#${rgb.slice(1).map(v => Math.min(255, Number(v)).toString(16).padStart(2, '0')).join('')}`
}

export interface CoverInput {
  pageId: string
  /** The new text, one entry per line. */
  lines: string[]
  size: number
  fontName: string
  /** Source page space (y up): start of the first line and the old paragraph. */
  left: number
  firstBaseline: number
  area: PageRect
  /** Source page → displayed page (y down), and the displayed height. */
  transform: readonly number[]
  height: number
  /** Page colour under the paragraph as hex; null when it is not one plain colour. */
  fill: string | null
}

export function coverOverlays(input: CoverInput, ids: [string, string] = [createId(), createId()]): Overlay[] {
  const t = input.transform
  const shown = (x: number, y: number) => ({ x: t[0] * x + t[2] * y + t[4], y: input.height - (t[1] * x + t[3] * y + t[5]) })
  const start = shown(input.left, input.firstBaseline)
  const box: Textbox = {
    id: ids[1], pageId: input.pageId, x: start.x, y: start.y, text: input.lines.join('\n'),
    fontSize: Math.round(input.size * 10) / 10, underline: false, ...paragraphFont(input.fontName),
  }
  if (!input.fill) return [box]
  const a = shown(input.area.left, input.area.bottom), b = shown(input.area.right, input.area.top)
  const pad = 1
  const cover: ShapeOverlay = {
    kind: 'shape', shape: 'rect', id: ids[0], pageId: input.pageId,
    x: Math.min(a.x, b.x) - pad, y: Math.min(a.y, b.y) - pad, width: Math.abs(b.x - a.x) + 2 * pad, height: Math.abs(b.y - a.y) + 2 * pad,
    rotation: 0, fill: input.fill, strokeColor: null, strokeWidth: 1,
  }
  return [cover, box]
}
