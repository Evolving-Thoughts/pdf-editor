// A watermark (T39.8): one line of text across the middle of chosen pages, turned, coloured and see-through. Like the page labels
// (T22) it is a textbox per page on the foil, so undo, drafts, page moves and the export carry it without a way of its own;
// unlike them it is not picked on the page but changed in its dialog, and it locks no paragraph for „Text ändern“.
// Geometry is in displayed page points (the page as seen: turned and cropped). Framework-free (ADR-004).
import { swapOverlays, type Command } from './commands'
import { createId, isWatermark, type Overlay, type Textbox, type WatermarkOverlay, type WatermarkSource } from './model'
import { parsePageRange, type MeasureText } from './pageLabels'
import { pageSize, type DocumentPage } from './pages'
import type { PageRect } from './rects'
import { MessageError, msg } from '../i18n'

export interface WatermarkConfig extends WatermarkSource {
  fontSize: number
  /** Hex color such as #808080. */
  color: string
  /** 0…1. */
  opacity: number
}

export const WATERMARK_FONT = 'helvetica' as const
export const WATERMARK_FONT_SIZE = { min: 8, max: 200 }
export const WATERMARK_OPACITY = { min: 0.05, max: 1 }
/** Of the font size: the middle of capital letters above the baseline, and how far letters reach up and down. */
const MIDDLE = 0.36, ASCENT = 0.75, DESCENT = 0.25

export interface PlannedWatermark { pageIndex: number; pageId: string; x: number; y: number; rotation: number; width: number }

/** „Nur zur Vorlage · 17.12.2026“; `date` comes already written in the language of the page. */
export const watermarkText = (source: Pick<WatermarkSource, 'text' | 'withDate'>, date: string) =>
  source.withDate ? `${source.text.trim()} · ${date}` : source.text.trim()

/** Clockwise degrees of the box, as textboxes turn, for a counter-clockwise angle as people give it. */
const rotationFor = (angle: number) => ((-angle % 360) + 360) % 360

/** A point of the line, `along` the baseline and `up` from it, for a box anchored at `x`/`y` (page points, y up). */
function linePoint(x: number, y: number, rotation: number, along: number, up: number) {
  const turn = rotation * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn)
  return { x: x + cos * along + sin * up, y: y - sin * along + cos * up }
}

/** Where the turned line reaches on its page. */
export function watermarkArea(item: Pick<PlannedWatermark, 'x' | 'y' | 'rotation' | 'width'>, fontSize: number): PageRect {
  const corners = [[0, -DESCENT], [item.width, -DESCENT], [item.width, ASCENT], [0, ASCENT]]
    .map(([along, up]) => linePoint(item.x, item.y, item.rotation, along, up * fontSize))
  const xs = corners.map(point => point.x), ys = corners.map(point => point.y)
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) }
}

/** The middle of the line on its page: the point the plan puts on the middle of the page. */
export function watermarkMiddle(item: Pick<PlannedWatermark, 'x' | 'y' | 'rotation' | 'width'>, fontSize: number) {
  return linePoint(item.x, item.y, item.rotation, item.width / 2, MIDDLE * fontSize)
}

/** The line centred on each chosen page as it is seen. Refuses settings it cannot draw and a line that would hang off a page. */
export function planWatermarks(pages: readonly DocumentPage[], config: WatermarkConfig, text: string, measure: MeasureText): PlannedWatermark[] {
  if (!text.trim()) throw new MessageError(msg('pages.labelTextMissing'))
  if (!(config.fontSize >= WATERMARK_FONT_SIZE.min && config.fontSize <= WATERMARK_FONT_SIZE.max)) throw new MessageError(msg('pages.watermarkFontSize', WATERMARK_FONT_SIZE.min, WATERMARK_FONT_SIZE.max))
  if (!(config.opacity >= WATERMARK_OPACITY.min && config.opacity <= WATERMARK_OPACITY.max)) throw new MessageError(msg('pages.watermarkOpacity'))
  if (!(config.angle >= -90 && config.angle <= 90)) throw new MessageError(msg('pages.watermarkAngle'))
  if (!/^#[0-9a-f]{6}$/i.test(config.color)) throw new MessageError(msg('pages.watermarkColor'))
  const chosen = parsePageRange(config.range, pages.length), rotation = rotationFor(config.angle)
  const width = measure(text, WATERMARK_FONT, config.fontSize, true)
  // The anchor is the start of the baseline; it lies so that the middle of the line is the middle of the page.
  const middle = watermarkMiddle({ x: 0, y: 0, rotation, width }, config.fontSize)
  return chosen.map(pageIndex => {
    const size = pageSize(pages[pageIndex])
    const item = { pageIndex, pageId: pages[pageIndex].id, x: size.width / 2 - middle.x, y: size.height / 2 - middle.y, rotation, width }
    const area = watermarkArea(item, config.fontSize)
    if (area.left < 0 || area.bottom < 0 || area.right > size.width || area.top > size.height)
      throw new MessageError(msg('pages.watermarkTooBig', pageIndex + 1))
    return item
  })
}

export function watermarkOverlays(planned: readonly PlannedWatermark[], config: WatermarkConfig, text: string): WatermarkOverlay[] {
  const source: WatermarkSource = { text: config.text.trim(), withDate: config.withDate, range: config.range, angle: config.angle }
  return planned.map(item => ({
    id: createId(), pageId: item.pageId, x: item.x, y: item.y, rotation: item.rotation, text, font: WATERMARK_FONT,
    fontSize: config.fontSize, bold: true, italic: false, underline: false, color: config.color.toLowerCase(), opacity: config.opacity,
    watermark: { ...source },
  }))
}

export const withoutWatermark = (overlays: readonly Overlay[]) => overlays.filter(overlay => !isWatermark(overlay))
export const hasWatermark = (overlays: readonly Overlay[]) => overlays.some(isWatermark)

/** The settings of the watermark on the foil, to open its dialog with; null when there is none. */
export function currentWatermark(overlays: readonly Overlay[]): WatermarkConfig | null {
  const first = overlays.find(isWatermark)
  if (!first) return null
  return { ...first.watermark, fontSize: first.fontSize, color: first.color ?? '#000000', opacity: first.opacity ?? 1 }
}

/** Setting, changing (`next`) or removing (null) the watermark: always one undo step that replaces the one before (ADR-002). */
export function watermarkCommand(overlays: readonly Overlay[], next: readonly Textbox[] | null): Command {
  const had = hasWatermark(overlays)
  const label = next ? msg(had ? 'objects.undo.watermarkChange' : 'objects.undo.watermark') : msg('objects.undo.watermarkRemove')
  return swapOverlays(label, overlays, [...withoutWatermark(overlays), ...(next ?? [])])
}
