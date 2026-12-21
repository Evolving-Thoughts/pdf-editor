import { describe, expect, it } from 'vitest'
import type { DocumentPage } from '../../src/core/pages'
import type { Redaction } from '../../src/core/redactions'
import { fitZoom, redactionPreview, sharedFill, shownMarks } from '../../src/core/redactionPreview'
import { IDLE, redactionRun } from '../../src/core/redactionRun'
import type { PreparedRedaction } from '../../src/core/pdf/redactDocument'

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

  it('shows the areas the dry run will redact once it is done (a word made whole), the drawn ones before and after a failure', () => {
    const drawn = [{ ...mark('1', 'a'), keep: 'initials' as const }]
    const whole = [{ ...mark('1', 'a'), x: 4, width: 120 }]
    const planning = redactionRun(IDLE, { type: 'start', runId: 'r', version: 3 })
    expect(shownMarks(planning, drawn)).toBe(drawn)
    const ready = redactionRun(planning, { type: 'ready', runId: 'r', result: { plans: [], marks: whole } as unknown as PreparedRedaction })
    expect(shownMarks(ready, drawn)).toBe(whole)
    expect(redactionPreview(shownMarks(ready, drawn), [page('a')])?.marks[0].width).toBe(120)
    const failed = redactionRun(planning, { type: 'fail', runId: 'r', message: { de: 'x' } as never })
    expect(shownMarks(failed, drawn)).toBe(drawn)
  })
})
