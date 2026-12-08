import { describe, expect, it } from 'vitest'
import { bandMarkers, markerBands, selectionBands } from '../../src/core/textHighlight'
import type { GlyphBox } from '../../src/core/textCover'

const pageHeight = 800
let nextWord = 0
/** One line of 10-point glyphs, 20 points high from `top` (origin at the top), words split at spaces. */
function line(text: string, left: number, top: number): GlyphBox[] {
  let word = nextWord++
  return [...text].flatMap((char, i) => {
    if (char === ' ') { word = nextWord++; return [] }
    return [{ left: left + i * 10, top, right: left + (i + 1) * 10, bottom: top + 20, word }]
  })
}
const first = line('Hallo schöne Welt', 100, 100), second = line('zweite Zeile hier', 100, 130)
const glyphs = [...first, ...second]
/** A drag in page points with the origin at the bottom, as the marker records it. */
const drag = (x1: number, top1: number, x2: number, top2: number) => [{ x: x1, y: pageHeight - top1 }, { x: x2, y: pageHeight - top2 }]

describe('the Textmarker snaps onto text', () => {
  it('covers the whole words a drag along one line crosses, in the line’s height', () => {
    // From inside „schöne“ to inside „Welt“: both words whole, „Hallo“ not.
    expect(markerBands(drag(185, 110, 255, 112), glyphs, pageHeight, 12)).toEqual([{ left: 160, top: 100, right: 270, bottom: 120 }])
  })

  it('gives every line a drag crosses its own band between the drag’s ends', () => {
    const bands = markerBands(drag(105, 108, 175, 138), glyphs, pageHeight, 12)
    expect(bands).toEqual([{ left: 100, top: 100, right: 220, bottom: 120 }, { left: 100, top: 130, right: 220, bottom: 150 }])
  })

  it('takes the nearest line for a drag just beside it, but not one further than half the marker away', () => {
    expect(markerBands(drag(105, 96, 140, 96), glyphs, pageHeight, 12)).toEqual([{ left: 100, top: 100, right: 150, bottom: 120 }])
    expect(markerBands(drag(105, 60, 140, 60), glyphs, pageHeight, 12)).toEqual([])
  })

  it('stays free without text under it', () => {
    expect(markerBands(drag(400, 110, 500, 110), glyphs, pageHeight, 12)).toEqual([])
    expect(markerBands(drag(105, 110, 140, 110), [], pageHeight, 12)).toEqual([])
  })

  it('makes one straight marker per band, as tall as the band and exactly as wide', () => {
    const [marker] = bandMarkers([{ left: 160, top: 100, right: 270, bottom: 120 }], 'p1', pageHeight, { fill: null, strokeColor: '#ffe34d', strokeWidth: 24 })
    expect(marker).toMatchObject({ shape: 'marker', pageId: 'p1', strokeColor: '#ffe34d', strokeWidth: 20 })
    // Round ends of half the stroke width reach the band’s edges.
    expect(marker.x - marker.strokeWidth / 2).toBeCloseTo(160)
    expect(marker.x + marker.width + marker.strokeWidth / 2).toBeCloseTo(270)
    expect(marker.y + marker.height / 2).toBeCloseTo(pageHeight - 110)
  })

  it('turns a selection over two lines into one band per line', () => {
    const quad = (left: number, top: number, right: number) => [{ x: left, y: top }, { x: right, y: top }, { x: right, y: top + 20 }, { x: left, y: top + 20 }]
    const bands = selectionBands([quad(160, 100, 220), quad(230, 100, 270), quad(100, 130, 160)])
    expect(bands).toHaveLength(2)
    expect(bands[0].top).toBeLessThan(100)
    expect(bands[1].top).toBeGreaterThan(120)
  })
})

describe('lines beside a tall sign', () => {
  it('keeps two lines apart that a tall note beside them reaches over', () => {
    const note: GlyphBox = { left: 300, top: 90, right: 315, bottom: 155, word: nextWord++ }
    const bands = markerBands(drag(105, 112, 140, 112), [note, ...first, ...second], pageHeight, 12)
    expect(bands).toEqual([{ left: 100, top: 100, right: 150, bottom: 120 }])
  })
})

describe('a line with a tall sign', () => {
  it('is not crossed by a drag along the next line that its sign reaches down to', () => {
    const above = line('moods', 100, 70), note: GlyphBox = { left: 300, top: 60, right: 315, bottom: 115, word: nextWord++ }
    expect(markerBands(drag(105, 112, 140, 112), [...above, note, ...first], pageHeight, 12)).toEqual([{ left: 100, top: 100, right: 150, bottom: 120 }])
  })
})
