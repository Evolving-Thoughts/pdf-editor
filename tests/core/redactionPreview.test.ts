import { describe, expect, it } from 'vitest'
import type { DocumentPage } from '../../src/core/pages'
import type { Redaction } from '../../src/core/redactions'
import { fitZoom, redactionPreview, sharedFill } from '../../src/core/redactionPreview'

const page = (id: string, rotation = 0): DocumentPage => ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation })
const mark = (id: string, pageId: string, fill: Redaction['fill'] = 'black'): Redaction => ({ id, pageId, x: 10, y: 10, width: 50, height: 20, fill })

describe('redaction preview', () => {
  it('shows the first touched page in document order, not in the order the areas were drawn, and counts the others', () => {
    const pages = [page('a'), page('b'), page('c'), page('d')]
    const preview = redactionPreview([mark('1', 'c'), mark('2', 'b'), mark('3', 'c'), mark('4', 'b')], pages)
    expect(preview).toMatchObject({ index: 1, more: 1 })
    expect(preview?.page.id).toBe('b')
    expect(preview?.marks.map(m => m.id)).toEqual(['2', '4'])
  })

  it('has nothing to show without areas or when their pages are gone', () => {
    expect(redactionPreview([], [page('a')])).toBeNull()
    expect(redactionPreview([mark('1', 'gone')], [page('a')])).toBeNull()
  })

  it('takes the turned size of a rotated page', () => {
    expect(redactionPreview([mark('1', 'a')], [page('a', 90)])?.size).toEqual({ width: 800, height: 600 })
  })

  it('names the shared fill, or mixed', () => {
    expect(sharedFill([])).toBeNull()
    expect(sharedFill([mark('1', 'a'), mark('2', 'a')])).toBe('black')
    expect(sharedFill([mark('1', 'a', 'white'), mark('2', 'b', 'white')])).toBe('white')
    expect(sharedFill([mark('1', 'a'), mark('2', 'a', 'white')])).toBe('mixed')
  })

  it('fits a page into the box and never enlarges it', () => {
    expect(fitZoom({ width: 600, height: 800 }, { width: 120, height: 120 })).toBeCloseTo(0.15)
    expect(fitZoom({ width: 600, height: 800 }, { width: 300, height: 1000 })).toBeCloseTo(0.5)
    expect(fitZoom({ width: 50, height: 50 }, { width: 120, height: 120 })).toBe(1)
  })
})
