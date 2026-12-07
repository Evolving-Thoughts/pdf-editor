import { describe, expect, test } from 'vitest'
import { isPlaceableTool, placeAt, type PlacementSettings } from '../../src/core/keyboardPlacement'
import { COMMENT_PIN_SIZE } from '../../src/core/comments'
import { DEFAULT_TEXT_STYLE } from '../../src/core/textboxes'
import { isComment, isShape, isTextbox } from '../../src/core/model'

const page = { width: 595, height: 842 }
const settings: PlacementSettings = {
  textStyle: DEFAULT_TEXT_STYLE,
  symbol: '✓',
  shapeStyle: { fill: null, strokeColor: '#2455c7', strokeWidth: 3 },
  markerStyle: { fill: null, strokeColor: '#ffe34d', strokeWidth: 24 },
  redactionFill: 'black',
}
const center = { x: 300, y: 400 }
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
