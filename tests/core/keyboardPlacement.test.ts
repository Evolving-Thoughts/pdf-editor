import { describe, expect, test } from 'vitest'
import { fillLines, isPlaceableTool, placementLines, textSpot, textSpotNotice } from '../../src/core/keyboardPlacement'
import { placementAt, type PlaceSettings } from '../../src/core/placing'
import type { StrokePoint } from '../../src/core/model'
import type { SearchFragment } from '../../src/core/search'
import type { GlyphBox } from '../../src/core/textCover'
import { COMMENT_PIN_SIZE } from '../../src/core/comments'
import { DEFAULT_TEXT_STYLE } from '../../src/core/textboxes'
import { isComment, isShape, isTextbox } from '../../src/core/model'
import { say } from '../../src/i18n'

const page = { width: 595, height: 842 }
const settings: PlaceSettings = {
  textStyle: DEFAULT_TEXT_STYLE,
  symbol: '✓',
  shapeStyle: { fill: null, strokeColor: '#2455c7', strokeWidth: 3 },
  markerStyle: { fill: null, strokeColor: '#ffe34d', strokeWidth: 24 },
  redactionFill: 'black',
}
const center = { x: 300, y: 400 }
/** Enter with the tool: the first object it sets (Setzen, T33.2). */
function placeAt(tool: string, pageId: string, point: StrokePoint, size: { width: number; height: number }, given: PlaceSettings) {
  const made = isPlaceableTool(tool) ? placementAt(tool, { pageId, page: size, point, via: 'key' }, given) : null
  return made && (made.kind === 'overlay' ? { kind: 'overlay' as const, overlay: made.overlays[0] } : { kind: 'redaction' as const, mark: made.marks[0] })
}
const middle = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

describe('placing by keyboard', () => {
  test('tools that set something on the page can place, drawing and view tools cannot', () => {
    for (const tool of ['text', 'comment', 'symbol', 'rect', 'ellipse', 'line', 'arrow', 'marker', 'redact']) expect(isPlaceableTool(tool)).toBe(true)
    for (const tool of ['select', 'pen', 'eraser', 'stamp', 'sourceText']) expect(isPlaceableTool(tool)).toBe(false)
  })

  test('a textbox starts empty at the point, with the current text style', () => {
    const placed = placeAt('text', 'p1', center, page, { ...settings, textStyle: { ...DEFAULT_TEXT_STYLE, fontSize: 18 } })
    expect(placed?.kind).toBe('overlay')
    const box = placed!.kind === 'overlay' ? placed!.overlay : null
    expect(box && isTextbox(box) && box.text).toBe('')
    expect(box && isTextbox(box) && box.fontSize).toBe(18)
    expect(box).toMatchObject({ pageId: 'p1' })
  })

  test('a symbol box carries the chosen symbol', () => {
    const placed = placeAt('symbol', 'p1', center, page, settings)
    expect(placed?.kind === 'overlay' && isTextbox(placed.overlay) && placed.overlay.text).toBe('✓')
  })

  test('a comment pin is centred on the point and stays on the page', () => {
    const placed = placeAt('comment', 'p1', center, page, settings)
    const pin = placed?.kind === 'overlay' && isComment(placed.overlay) ? placed.overlay : null
    expect(pin).toMatchObject({ x: center.x - COMMENT_PIN_SIZE / 2, y: center.y + COMMENT_PIN_SIZE / 2, note: '' })
    const corner = placeAt('comment', 'p1', { x: 0, y: 0 }, page, settings)
    expect(corner?.kind === 'overlay' && corner.overlay).toMatchObject({ x: 0, y: COMMENT_PIN_SIZE })
  })

  test('a second comment by Enter moves aside instead of lying on the first (T26.6)', () => {
    const first = { x: center.x - COMMENT_PIN_SIZE / 2, y: center.y + COMMENT_PIN_SIZE / 2 }
    const placed = placeAt('comment', 'p1', center, page, { ...settings, pins: [first] })
    const pin = placed?.kind === 'overlay' && isComment(placed.overlay) ? placed.overlay : null
    expect(pin && Math.abs(pin.x - first.x) >= COMMENT_PIN_SIZE || pin && Math.abs(pin.y - first.y) >= COMMENT_PIN_SIZE).toBe(true)
  })

  test('shapes get a starting size around the point', () => {
    for (const tool of ['rect', 'ellipse', 'line', 'arrow', 'marker'] as const) {
      const placed = placeAt(tool, 'p1', center, page, settings)
      const shape = placed?.kind === 'overlay' && isShape(placed.overlay) ? placed.overlay : null
      expect(shape?.shape).toBe(tool)
      expect(shape!.width).toBeGreaterThan(40)
      const mid = middle(shape!)
      expect(mid.x).toBeCloseTo(center.x)
      expect(mid.y).toBeCloseTo(center.y)
    }
  })

  test('shapes take their own style; the marker its marker style', () => {
    const rect = placeAt('rect', 'p1', center, page, settings)
    const marker = placeAt('marker', 'p1', center, page, settings)
    expect(rect?.kind === 'overlay' && rect.overlay).toMatchObject({ strokeColor: '#2455c7', strokeWidth: 3 })
    expect(marker?.kind === 'overlay' && marker.overlay).toMatchObject({ strokeColor: '#ffe34d', strokeWidth: 24 })
  })

  test('a redaction area is pending, centred and in the chosen fill', () => {
    const placed = placeAt('redact', 'p1', center, page, { ...settings, redactionFill: 'white' })
    expect(placed?.kind).toBe('redaction')
    const mark = placed!.kind === 'redaction' ? placed!.mark : null
    expect(mark).toMatchObject({ pageId: 'p1', fill: 'white' })
    expect(middle(mark!).x).toBeCloseTo(center.x)
    expect(middle(mark!).y).toBeCloseTo(center.y)
  })

  test('near the edge, the object is pushed fully onto the page', () => {
    const tiny = { width: 100, height: 60 }
    for (const tool of ['rect', 'redact'] as const) {
      const placed = placeAt(tool, 'p1', { x: 98, y: 2 }, tiny, settings)
      const box = placed!.kind === 'overlay' ? placed!.overlay as { x: number; y: number; width: number; height: number } : placed!.mark
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(tiny.width + 1e-9)
      expect(box.y + box.height).toBeLessThanOrEqual(tiny.height + 1e-9)
    }
  })

  test('other tools place nothing', () => {
    expect(placeAt('pen', 'p1', center, page, settings)).toBeNull()
    expect(placeAt('select', 'p1', center, page, settings)).toBeNull()
  })
})

describe('where Enter sets a textbox (T28.1)', () => {
  const fragment = (text: string, left: number, top: number, width: number, height = 12): SearchFragment =>
    ({ text, quad: [{ x: left, y: top }, { x: left + width, y: top }, { x: left + width, y: top + height }, { x: left, y: top + height }], baseline: 0.8 })
  // The visible part of the page, origin top left; its middle in PDF points (y upwards).
  const view = { left: 0, top: 100, right: 595, bottom: 500 }
  const middle = { x: 297.5, y: 842 - 300 }
  const label = fragment('Name:', 70, 200, 40)
  const glyphs: GlyphBox[] = [{ left: 70, top: 200, right: 110, bottom: 212, baseline: 209.6 }]

  test('fill lines are runs of underscores or dots, with the baseline of their text', () => {
    const lines = fillLines([fragment('Name: ______________', 70, 200, 200), fragment('Ort ........ Datum', 70, 260, 180), fragment('Ende.', 70, 300, 30)])
    expect(lines).toHaveLength(2)
    expect(lines[0].left).toBeCloseTo(70 + 200 * 6 / 20)
    expect(lines[0].right).toBeCloseTo(270)
    expect(lines[0].baseline).toBeCloseTo(200 + 12 * 0.8)
    expect(lines[1].left).toBeCloseTo(70 + 180 * 4 / 18)
    expect(fillLines([fragment('z. B. … und so', 70, 200, 100), fragment('a__b', 70, 220, 40)])).toEqual([])
  })

  test('without a selection or a line in sight, the middle stays and the notice says so', () => {
    const spot = textSpot({ middle, pageSize: page, view, glyphs, lines: [], selection: null })
    expect(spot).toEqual({ at: 'middle', point: middle })
    expect(say(textSpotNotice(spot.at, 2))).toBe('Textfeld auf Seite 2 gesetzt, in der Mitte des sichtbaren Bereichs.')
  })

  test('a selected text in sight: the box starts right after it, on its baseline', () => {
    const spot = textSpot({ middle, pageSize: page, view, glyphs, lines: [], selection: { left: 70, top: 200, right: 110, bottom: 212 } })
    expect(spot.at).toBe('selection')
    expect(spot.point.x).toBeGreaterThan(110)
    expect(spot.point.x).toBeLessThan(118)
    expect(spot.point.y).toBeCloseTo(842 - 209.6)
    expect(say(textSpotNotice('selection', 1))).toBe('Textfeld auf Seite 1 gesetzt, hinter dem markierten Text.')
  })

  test('a selection out of sight counts for nothing', () => {
    const spot = textSpot({ middle, pageSize: page, view, glyphs, lines: [], selection: { left: 70, top: 700, right: 110, bottom: 712 } })
    expect(spot.at).toBe('middle')
  })

  test('the fill line in sight nearest the middle takes the box, at its start on its baseline', () => {
    const lines = fillLines([label, fragment('__________', 120, 200, 150), fragment('__________', 120, 310, 150), fragment('__________', 120, 650, 150)])
    const spot = textSpot({ middle, pageSize: page, view, glyphs, lines, selection: null })
    expect(spot.at).toBe('line')
    expect(spot.point.x).toBeCloseTo(121)
    expect(spot.point.y).toBeCloseTo(842 - (310 + 12 * 0.8))
    expect(say(textSpotNotice('line', 1))).toBe('Textfeld auf Seite 1 gesetzt, auf der Linie zum Ausfüllen.')
    expect(say(textSpotNotice('line', 1), 'en')).toBe('Text box placed on page 1, on the line to fill in.')
  })

  test('a line out of sight leaves the middle; a selection goes before a line', () => {
    const far = fillLines([fragment('__________', 120, 650, 150)])
    expect(textSpot({ middle, pageSize: page, view, glyphs, lines: far, selection: null }).at).toBe('middle')
    const near = fillLines([fragment('__________', 120, 310, 150)])
    expect(textSpot({ middle, pageSize: page, view, glyphs, lines: near, selection: { left: 70, top: 200, right: 110, bottom: 212 } }).at).toBe('selection')
  })

  test('a selection at the right edge keeps the box on the page', () => {
    const spot = textSpot({ middle, pageSize: page, view, glyphs: [], lines: [], selection: { left: 500, top: 200, right: 594, bottom: 212 } })
    expect(spot.point.x).toBeLessThanOrEqual(page.width - 20)
  })
})

describe('which lines Enter may fill on a page', () => {
  const typed: GlyphBox = { left: 50, top: 100, right: 200, bottom: 112, baseline: 110 }
  const drawn: GlyphBox = { left: 50, top: 300, right: 300, bottom: 300.7, baseline: 300 }
  test('a page without form fields: the fill lines of its text and the lines drawn to write on', () => {
    expect(placementLines([typed], [drawn], false)).toEqual([typed, drawn])
  })
  // The form field suggestions leave such a page alone for the same reason: its drawn lines are where its own fields sit.
  test('a page with native form fields keeps only the fill lines of its text', () => {
    expect(placementLines([typed], [drawn], true)).toEqual([typed])
  })
})
