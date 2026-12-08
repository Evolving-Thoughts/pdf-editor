import { describe, expect, it } from 'vitest'
import { pageBackground } from '../../src/ui/pageBackground'
import type { SourcePageGeometry } from '../../src/core/pdf/loadPdf'

const size = { width: 100, height: 100, sourceTransform: [1, 0, 0, -1, 0, 100] } as unknown as SourcePageGeometry
const rect = { left: 10, right: 30, top: 80, bottom: 60 }

function canvasWith(getImageData: () => { data: Uint8ClampedArray }) {
  return { width: 100, height: 100, getContext: () => ({ getImageData }) } as unknown as HTMLCanvasElement
}

describe('pageBackground', () => {
  it('finds the most frequent colour of the page under the rectangles', () => {
    const canvas = canvasWith(() => ({ data: new Uint8ClampedArray(20 * 20 * 4).map((_, i) => (i % 4 === 3 ? 255 : 240)) }))
    expect(pageBackground(canvas, [rect], size)).toBe('rgb(240,240,240)')
  })

  it('falls back to white when the canvas cannot be read', () => {
    const canvas = canvasWith(() => { throw new DOMException('tainted', 'SecurityError') })
    expect(pageBackground(canvas, [rect], size)).toBe('#fff')
  })
})
