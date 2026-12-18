/** „Als Textfeld darüberlegen“: the new text as an ordinary textbox over the
 * paragraph, on a field in the page colour that hides the old text on screen
 * and in the export. The old text stays in the PDF underneath. */
import { createId } from '../model'
import type { Overlay, OverlayFont, ShapeOverlay, Textbox } from '../model'
import { baseFontName } from './sourceTypes'
import type { PageRect } from '../rects'
import { sourcePointToShown, sourceToShown, type PageFrame } from './pageBounds'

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
  /** How the document shows the page (its box, scale and turn): overlays live on the shown page. */
  frame: PageFrame
  /** Page colour under the paragraph as hex; null when it is not one plain colour. */
  fill: string | null
}

export function coverOverlays(input: CoverInput, ids: [string, string] = [createId(), createId()]): Overlay[] {
  const { frame } = input
  const start = sourcePointToShown(frame, input.left, input.firstBaseline)
  // On a turned page the text runs along the source lines: the box turns with the page.
  const turn = ((frame.rotation % 360) + 360) % 360
  const box: Textbox = {
    id: ids[1], pageId: input.pageId, x: start.x, y: start.y, text: input.lines.join('\n'),
    fontSize: Math.round(input.size * frame.unit * 10) / 10, underline: false, ...paragraphFont(input.fontName), ...(turn ? { rotation: turn } : {}),
  }
  if (!input.fill) return [box]
  const area = sourceToShown(frame, input.area)
  const pad = 1
  const cover: ShapeOverlay = {
    kind: 'shape', shape: 'rect', id: ids[0], pageId: input.pageId,
    x: area.left - pad, y: area.bottom - pad, width: area.right - area.left + 2 * pad, height: area.top - area.bottom + 2 * pad,
    rotation: 0, fill: input.fill, strokeColor: null, strokeWidth: 1,
  }
  return [cover, box]
}
