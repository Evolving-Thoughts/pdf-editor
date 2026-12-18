import { describe, expect, it } from 'vitest'
import type { PageViewport } from 'pdfjs-dist'
import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import { searchFragments } from '../../src/core/pdf/pageText'

const viewport = { scale: 1, convertToViewportPoint: (x: number, y: number) => [x, 800 - y] } as unknown as PageViewport
const content = (ascent: number, descent: number) => ({
  items: [{ str: 'q', dir: 'ltr', width: 10, height: 24, transform: [24, 0, 0, 24, 100, 700], fontName: 'f', hasEOL: false }],
  styles: { f: { fontFamily: 'sans-serif', ascent, descent, vertical: false } },
}) as unknown as TextContent
const extent = (content: TextContent) => {
  const ys = searchFragments(content, viewport)[0].quad.map(point => point.y)
  return { top: Math.min(...ys), bottom: Math.max(...ys) }
}

describe('search geometry of a font', () => {
  it('keeps the box a text font gives, from its ascent to its descent', () => {
    expect(extent(content(0.75, -0.25))).toEqual({ top: 100 - 18, bottom: 100 + 6 })
  })

  it('does not let a symbol font that claims 1.3 sizes both ways reach into the lines around it', () => {
    // The music font of a choir score: a note 24 points high would otherwise reach 31.6 points above and below.
    const { top, bottom } = extent(content(1.318, -1.317))
    expect(top).toBeCloseTo(100 - 24 * 1.1)
    expect(bottom).toBeCloseTo(100 + 24 * 0.35)
  })

  it('a standard font pdf.js gives no ascent for (Courier, Times: NaN) still gets a box, so its text can be found and redacted', () => {
    const { top, bottom } = extent(content(NaN, NaN))
    expect(top).toBeCloseTo(100 - 24 * 0.8)
    expect(bottom).toBeCloseTo(100 + 24 * 0.2)
  })
})
