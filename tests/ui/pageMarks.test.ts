import { describe, expect, test } from 'vitest'
import type { DocumentPage } from '../../src/core/pages'
import { pageMark } from '../../src/ui/pageMarks'

const page = (extra: Partial<DocumentPage> = {}): DocumentPage => ({
  id: 'p', name: 'p', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0, ...extra,
})
const frame = { box: page().box, unit: 1, rotation: 0 }

describe('the lock at a page says why, in a word and a sentence', () => {
  test('a precisely redacted page', () => {
    const mark = pageMark(page({ redacted: true, redaction: { as: 'precise', areas: [], frame } }), undefined)
    expect(mark).toEqual({
      word: 'geschwärzt',
      text: 'Diese Seite ist genau geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, Text und Bilder daneben bleiben erhalten. Text ändern geht hier nicht mehr.',
    })
  })

  test('a page redacted as an image, also one from before T26.4 without details', () => {
    const raster = 'Diese Seite ist als Bild geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, die ganze Seite ist jetzt ein Bild. Text ändern geht hier nicht mehr.'
    expect(pageMark(page({ redacted: true, redaction: { as: 'raster', reason: 'image-filter', areas: [], frame } }), undefined)?.text).toBe(raster)
    expect(pageMark(page({ redacted: true }), undefined)?.text).toBe(raster)
  })

  test('the bar button names the page instead of „Diese Seite“ and adds that other pages still work', () => {
    expect(pageMark(page({ redacted: true, redaction: { as: 'precise', areas: [], frame } }), undefined, 2)?.text)
      .toBe('Seite 2 ist genau geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, Text und Bilder daneben bleiben erhalten. Text ändern geht dort nicht mehr, auf anderen Seiten schon.')
  })

  test('paragraphs locked by edits, and pages Text ändern cannot touch, say „gesperrt“', () => {
    expect(pageMark(page(), { kind: 'paragraphs', locked: 1, total: 3 })).toEqual({ word: 'gesperrt', text: 'Text ändern: 1 Absatz gesperrt' })
    expect(pageMark(page(), { kind: 'paragraphs', locked: 3, total: 3 })).toEqual({ word: 'gesperrt', text: 'Text ändern: alle Absätze gesperrt' })
    expect(pageMark(page({ hasForms: true }), { kind: 'page', text: 'Auf dieser Seite kannst du den Originaltext nicht ändern, weil sie ein ausfüllbares Formular ist.' }))
      .toEqual({ word: 'gesperrt', text: 'Text ändern: auf dieser Seite nicht möglich' })
  })

  test('the redaction wins over a lock, and a page without either has no mark', () => {
    expect(pageMark(page({ redacted: true }), { kind: 'page', text: 'x' })?.word).toBe('geschwärzt')
    expect(pageMark(page(), undefined)).toBeNull()
  })
})
