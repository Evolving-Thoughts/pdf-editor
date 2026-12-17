import { describe, expect, it } from 'vitest'
import type { CommentOverlay, FieldOverlay, ImageOverlay, ShapeOverlay, Stroke, Textbox } from '../../src/core/model'
import type { Redaction } from '../../src/core/redactions'
import type { PageRect } from '../../src/core/rects'
import {
  areaOf, boxOf, carried, carryPlace, changesOf, changesPage, groupStep, KINDS, kindOf, moved, resized, type KindName, type PageThing,
} from '../../src/core/objectGeometry'

const page = { width: 600, height: 800 }
const samples: Record<KindName, PageThing> = {
  stroke: { id: 'stroke', pageId: 'p1', points: [{ x: 200, y: 300 }, { x: 260, y: 340 }], color: '#000', width: 2, clips: [[{ x: 200, y: 300 }, { x: 210, y: 300 }, { x: 210, y: 310 }]] } satisfies Stroke,
  image: { kind: 'image', id: 'image', pageId: 'p1', x: 200, y: 300, width: 80, height: 40, lockAspectRatio: true, dataUrl: 'data:image/png;base64,', pixelWidth: 160, pixelHeight: 80, name: 'Bild' } satisfies ImageOverlay,
  shape: { kind: 'shape', shape: 'rect', id: 'shape', pageId: 'p1', x: 200, y: 300, width: 80, height: 40, rotation: 0, fill: null, strokeColor: '#2455c7', strokeWidth: 3 } satisfies ShapeOverlay,
  comment: { kind: 'comment', id: 'comment', pageId: 'p1', x: 200, y: 300, note: 'Hallo', createdAt: 1 } satisfies CommentOverlay,
  textbox: { id: 'textbox', pageId: 'p1', x: 200, y: 300, text: 'Name', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false } satisfies Textbox,
  field: { kind: 'field', field: 'text', id: 'field', pageId: 'p1', x: 200, y: 300, width: 80, height: 16, name: 'Name', value: '' } satisfies FieldOverlay,
  redaction: { id: 'redaction', pageId: 'p1', x: 200, y: 300, width: 80, height: 40, fill: 'black', origin: 'drawn' } satisfies Redaction,
}
const kinds = Object.keys(KINDS) as KindName[]
const width = (box: PageRect) => box.right - box.left
const near = (a: PageRect, b: PageRect) => (['left', 'right', 'top', 'bottom'] as const).forEach(side => expect(a[side]).toBeCloseTo(b[side]))
const on = (box: PageRect) => box.left >= -1e-9 && box.bottom >= -1e-9 && box.right <= page.width + 1e-9 && box.top <= page.height + 1e-9

describe('every kind in space keeps the same rules (T33.3)', () => {
  it('the table names every kind, and each sample is told as its own kind', () => {
    expect(kinds).toEqual(['stroke', 'image', 'shape', 'comment', 'textbox', 'field', 'redaction'])
    for (const name of kinds) expect(kindOf(samples[name])).toBe(name)
  })

  for (const name of kinds) describe(name, () => {
    const item = samples[name]

    it('no step: it stays where it is', () => {
      expect(changesOf(moved(item, { dx: 0, dy: 0 }, page))).toEqual(changesOf(item))
    })

    it('a step and back: the same place again, away from the edges', () => {
      const there = moved(item, { dx: 30, dy: -20 }, page)
      expect(changesOf(there)).not.toEqual(changesOf(item))
      expect(changesOf(moved(there, { dx: -30, dy: 20 }, page))).toEqual(changesOf(item))
      near(boxOf(moved(there, { dx: -30, dy: 20 }, page)), boxOf(item))
    })

    it('its area holds its box: what it covers is never less than what is moved (E3)', () => {
      const box = boxOf(item), area = areaOf(item)!
      expect(area.left).toBeLessThanOrEqual(box.left + 1e-9)
      expect(area.bottom).toBeLessThanOrEqual(box.bottom + 1e-9)
      expect(area.right).toBeGreaterThanOrEqual(box.right - 1e-9)
      expect(area.top).toBeGreaterThanOrEqual(box.top - 1e-9)
    })

    it('a step the area takes whole: the area moves by it (E3)', () => {
      const before = areaOf(item)!, after = areaOf(moved(item, { dx: 30, dy: -20 }, page))!
      near(after, { left: before.left + 30, right: before.right + 30, top: before.top - 20, bottom: before.bottom - 20 })
    })

    it('a half turn keeps the area where the kind turns; a quarter turn swaps its sides (E3)', () => {
      if (!('rotation' in item) && name !== 'textbox' && name !== 'image') return
      const area = areaOf(item)!, half = areaOf({ ...item, rotation: 180 } as PageThing)!, quarter = areaOf({ ...item, rotation: 90 } as PageThing)!
      expect(width(half)).toBeCloseTo(width(area))
      expect(width(quarter)).toBeCloseTo(area.top - area.bottom)
      expect(quarter.top - quarter.bottom).toBeCloseTo(width(area))
    })

    it('a step the box takes whole: the box moves by it', () => {
      const before = boxOf(item), after = boxOf(moved(item, { dx: 30, dy: -20 }, page))
      near(after, { left: before.left + 30, right: before.right + 30, top: before.top - 20, bottom: before.bottom - 20 })
    })

    it('a step far over the edge: it stops on the page, and a group of it alone takes the step it took', () => {
      for (const step of [{ dx: 5000, dy: 5000 }, { dx: -5000, dy: -5000 }]) {
        const after = moved(item, step, page), anchor = changesOf(after) as { x?: number; y?: number }
        if (name === 'textbox') expect(anchor.x! >= 0 && anchor.x! <= page.width && anchor.y! >= 0 && anchor.y! <= page.height).toBe(true)
        else expect(on(boxOf(after)), JSON.stringify(boxOf(after))).toBe(true)
        const common = groupStep([item], step, page), alone = moved(item, common, page)
        expect(changesOf(alone)).toEqual(changesOf(after))
      }
    })

    it('carried where it stands at full size: only the page changes', () => {
      const box = boxOf(item)
      const [there] = carried([item], [item.id], { pageId: 'p2', page, at: { x: box.left, y: box.top } })!
      expect(there.pageId).toBe('p2')
      expect(there.id).toBe(item.id)
      near(boxOf(there), box)
    })

    it('carried onto a smaller page: pushed fully onto it, scaled where the kind has a size', () => {
      const small = { width: 10, height: 8 }, box = boxOf(item)
      const place = carryPlace(box, { page: small })
      const [there] = carried([item], [item.id], { pageId: 'p2', page: small, at: { x: 0, y: small.height } })!
      if (name === 'comment') expect(changesOf(there)).toEqual({ x: 0, y: small.height })
      else expect(width(boxOf(there))).toBeCloseTo(width(box) * place.scale)
      expect(place.scale).toBeLessThan(1)
    })

    it('resized by a corner where it has corners; without corners it stays the same object', () => {
      const bigger = resized(item, 'se', { dx: 20, dy: -10 }, page)
      if (KINDS[name].resize) {
        expect(width(boxOf(bigger))).toBeGreaterThan(width(boxOf(item)))
        expect(changesOf(resized(item, 'se', { dx: 0, dy: 0 }, page))).toEqual(changesOf(item))
      } else expect(bigger).toBe(item)
    })

    it('may change pages, unless it belongs to its page', () => {
      expect(changesPage(item)).toBe(true)
    })
  })

  it('what belongs to its page stays: Textmarker, page labels, areas tied to text', () => {
    const shape = samples.shape as ShapeOverlay, box = samples.textbox as Textbox, mark = samples.redaction as Redaction
    expect(changesPage({ ...shape, shape: 'marker', markerPoints: [{ x: 0, y: 0 }, { x: 1, y: 0 }] })).toBe(false)
    expect(changesPage({ ...box, labelGroup: 'g' })).toBe(false)
    expect(changesPage({ ...mark, origin: 'text' })).toBe(false)
    expect(carried([{ ...mark, origin: 'text' }], ['redaction'], { pageId: 'p2', page })).toBeNull()
  })

  it('a group stops as a whole: every member takes the same step, the one at the edge decides', () => {
    const atEdge = { ...(samples.image as ImageOverlay), x: page.width - 90 }
    const step = groupStep([samples.textbox, samples.stroke, atEdge], { dx: 50, dy: 0 }, page)
    expect(step).toEqual({ dx: 10, dy: 0 })
  })
})
