import { describe, expect, it } from 'vitest'
import { textboxFragments, textboxGroups, type MeasureLine } from '../../src/core/foilSearch'
import type { Textbox } from '../../src/core/model'
import { areaOf } from '../../src/core/objectGeometry'
import type { DocumentPage } from '../../src/core/pages'
import { searchDocument } from '../../src/core/search'

const height = 800
const box: Textbox = { id: 't', pageId: 'p', x: 100, y: 500, text: 'iiii MMMM', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false }
/** A proportional font: a narrow i, a wide M, like the editor's Helvetica. */
const proportional: MeasureLine = text => [...text].reduce((sum, char) => sum + (char === 'i' ? 2.2 : char === 'M' ? 8.3 : 2.8), 0)
const xs = (points: readonly { x: number }[]) => points.map(point => point.x)

describe('Text on the foil in the search (T34.3)', () => {
  it('without a font measurement a line is as wide as the area estimates it, and turned with the box like its area', () => {
    const turned = { ...box, rotation: 30 }
    const [line] = textboxFragments(turned, height)
    const area = areaOf(turned)!
    // The line's corners, back in page points (y up), lie inside the area.
    for (const point of line.quad) {
      expect(point.x).toBeGreaterThanOrEqual(area.left - 1e-9)
      expect(point.x).toBeLessThanOrEqual(area.right + 1e-9)
      expect(height - point.y).toBeGreaterThanOrEqual(area.bottom - 1e-9)
      expect(height - point.y).toBeLessThanOrEqual(area.top + 1e-9)
    }
    expect(Math.max(...xs(textboxFragments(box, height)[0].quad)) - box.x).toBeCloseTo(areaOf(box)!.right - box.x)
  })

  it('the font measurement stays: only it puts a hit in a textbox on its letters, the area estimates every letter alike', () => {
    const pages: DocumentPage[] = [{ id: 'p', name: '1', sourceId: 'o', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height }, unit: 1, rotation: 0 }]
    const hitStart = (measure?: MeasureLine) => {
      const groups = textboxGroups([box], [{ width: 600, height }], pages, measure)
      const [hit] = searchDocument(groups, 'MMMM')
      return Math.min(...xs(hit.polygons[0]))
    }
    // „iiii “ is narrow: measured, the hit starts just after it; estimated, every letter is as wide, so it starts far too late.
    const measured = hitStart(proportional), estimated = hitStart()
    expect(measured).toBeCloseTo(box.x + proportional('iiii ', box))
    expect(estimated - measured).toBeGreaterThan(10)
  })

  it('a textbox fully off its page is not searched', () => {
    const pages: DocumentPage[] = [{ id: 'p', name: '1', sourceId: 'o', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height }, unit: 1, rotation: 0 }]
    const groups = textboxGroups([{ ...box, x: 900 }], [{ width: 600, height }], pages, proportional)
    expect(searchDocument(groups, 'MMMM')).toEqual([])
    expect(searchDocument(textboxGroups([box], [{ width: 600, height }], pages, proportional), 'MMMM')).toHaveLength(1)
  })
})
