// The text of the foil's textboxes for the search (T34.3): one fragment per line, turned with its box like its area.
// Framework-free (ADR-004); the font measurement is a port.
import { isTextbox, type Overlay, type Textbox } from './model'
import { estimatedLineWidth, textPoint } from './objectGeometry'
import { resolvedOverlayClips } from './overlayClipping'
import type { DocumentPage } from './pages'
import { visibleFragments, type SearchFragment, type SearchGroup } from './search'
import { TEXT_LINE_HEIGHT } from './textLayout'

/** How wide a piece of a textbox's line is drawn, in page points. */
export type MeasureLine = (text: string, box: Textbox) => number

/** The lines of one textbox, in screen page points (y down). Measured, a hit lies on its letters; without a measurement the
 *  lines are as wide as the area estimates them. */
export function textboxFragments(box: Textbox, pageHeight: number, measure?: MeasureLine): SearchFragment[] {
  const point = (along: number, below: number) => {
    const at = textPoint(box, along, below)
    return { x: at.x, y: pageHeight - at.y }
  }
  return box.text.split('\n').map((text, line) => {
    const width = measure ? measure(text, box) : estimatedLineWidth(text, box)
    const top = line * box.fontSize * TEXT_LINE_HEIGHT - box.fontSize * 0.85, bottom = top + box.fontSize
    const advances = measure && width > 0
      ? Array.from({ length: text.length + 1 }, (_, i) => measure(text.slice(0, i), box) / width)
      : undefined
    return { text, breakAfter: true, advances, quad: [point(0, top), point(width, top), point(width, bottom), point(0, bottom)] }
  })
}

/** Every textbox as a search group of its page. What lies fully outside the page or its clip is not searched. */
export function textboxGroups(overlays: readonly Overlay[], sizes: readonly { width: number; height: number }[], pages: readonly DocumentPage[], measure?: MeasureLine): SearchGroup[] {
  return overlays.filter(isTextbox).flatMap(box => {
    const pageIndex = pages.findIndex(page => page.id === box.pageId), size = sizes[pageIndex]
    if (!size) return []
    const clips = resolvedOverlayClips(box).map(polygon => polygon.map(v => ({ x: v.x, y: size.height - v.y })))
    return [{ pageIndex, fragments: visibleFragments(textboxFragments(box, size.height, measure), size, clips), textbox: true }]
  })
}
