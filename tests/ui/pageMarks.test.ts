import { describe, expect, test } from 'vitest'
import type { DocumentPage } from '../../src/core/pages'
import { pageMark } from '../../src/ui/pageMarks'

const page = (extra: Partial<DocumentPage> = {}): DocumentPage => ({
  id: 'p', name: 'p', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0, ...extra,
})
const frame = { box: page().box, unit: 1, rotation: 0 }

const precise = page({ redacted: true, redaction: { as: 'precise', areas: [], frame } })
const one = { kind: 'paragraphs', locked: 1, total: 3 } as const
const form = { kind: 'page', text: 'Auf dieser Seite kannst du den Originaltext nicht ändern, weil sie ein ausfüllbares Formular ist.' } as const

describe('the lock at a page says why, in a word and a sentence', () => {
  test('a precisely redacted page', () => {
    const mark = pageMark(precise, undefined, 'edit')
    expect(mark).toEqual({
      word: 'geschwärzt',
      text: 'Diese Seite ist genau geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, Text und Bilder daneben bleiben erhalten. Text ändern geht hier nicht mehr.',
    })
  })

  test('a page redacted as an image, also one from before T26.4 without details', () => {
    const raster = 'Diese Seite ist als Bild geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, die ganze Seite ist jetzt ein Bild. Text ändern geht hier nicht mehr.'
    expect(pageMark(page({ redacted: true, redaction: { as: 'raster', reason: 'image-filter', areas: [], frame } }), undefined, 'edit')?.text).toBe(raster)
    expect(pageMark(page({ redacted: true }), undefined, 'edit')?.text).toBe(raster)
  })

  test('the bar button names the page instead of „Diese Seite“ and adds that other pages still work', () => {
    expect(pageMark(precise, undefined, 'edit', 2)?.text)
      .toBe('Seite 2 ist genau geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt, Text und Bilder daneben bleiben erhalten. Text ändern geht dort nicht mehr, auf anderen Seiten schon.')
  })

  test('the redaction wins over a lock, and a page without either has no mark', () => {
    for (const mode of ['edit', 'sourceText'] as const) {
      expect(pageMark(page({ redacted: true }), form, mode)?.word).toBe('geschwärzt')
      expect(pageMark(page(), undefined, mode)).toBeNull()
    }
  })
})

describe('„gesperrt“ only in „Text ändern“ (T27.6)', () => {
  test('in „Text ändern“ locked paragraphs and pages say „gesperrt“, with the reason in the sentence', () => {
    expect(pageMark(page(), one, 'sourceText')).toEqual({ word: 'gesperrt', text: 'Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist' })
    expect(pageMark(page(), { kind: 'paragraphs', locked: 2, total: 3 }, 'sourceText')?.text).toBe('Text ändern: 2 Absätze gesperrt, weil darauf etwas ergänzt ist')
    expect(pageMark(page(), { kind: 'paragraphs', locked: 3, total: 3 }, 'sourceText')?.text).toBe('Text ändern: alle Absätze gesperrt, weil darauf etwas ergänzt ist')
    expect(pageMark(page({ hasForms: true }), form, 'sourceText')).toEqual({ word: 'gesperrt', text: 'Text ändern: auf dieser Seite nicht möglich' })
  })

  test('while editing, locked paragraphs are a sign without a word; the sentence stays for the tooltip', () => {
    expect(pageMark(page(), one, 'edit')).toEqual({ word: null, text: 'Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist' })
  })

  test('while editing, a page „Text ändern“ cannot touch at all has no mark (a form PDF would carry it on every page)', () => {
    expect(pageMark(page({ hasForms: true }), form, 'edit')).toBeNull()
  })

  test('no lock in any count says „gesperrt“ outside „Text ändern“, and „geschwärzt“ is said in both', () => {
    for (let total = 1; total <= 4; total++) for (let locked = 1; locked <= total; locked++)
      expect(pageMark(page(), { kind: 'paragraphs', locked, total }, 'edit')?.word).toBeNull()
    for (const mode of ['edit', 'sourceText'] as const) expect(pageMark(precise, one, mode)?.word).toBe('geschwärzt')
  })
})
