import { describe, expect, test } from 'vitest'
import type { DocumentPage } from '../../src/core/pages'
import { pageMark, railNotes, railPageName } from '../../src/ui/pageMarks'
import type { FoilItem } from '../../src/core/foil'
import { msg } from '../../src/i18n'

const page = (extra: Partial<DocumentPage> = {}): DocumentPage => ({
  id: 'p', name: 'p', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0, ...extra,
})
const frame = { box: page().box, unit: 1, rotation: 0 }

const precise = page({ redacted: true, redaction: { as: 'precise', areas: [], frame } })
const one = { kind: 'paragraphs', locked: 1, total: 3 } as const
const form = { kind: 'page', text: 'Auf dieser Seite kannst du den Originaltext nicht ändern, weil sie zu einem XFA-Formular gehört.' } as const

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
    expect(pageMark(page({ hasXfa: true }), form, 'sourceText')).toEqual({ word: 'gesperrt', text: 'Text ändern: auf dieser Seite nicht möglich' })
  })

  test('while editing, locked paragraphs are a sign without a word; the sentence stays for the tooltip', () => {
    expect(pageMark(page(), one, 'edit')).toEqual({ word: null, text: 'Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist' })
  })

  test('while editing, a page „Text ändern“ cannot touch at all has no mark (a form PDF would carry it on every page)', () => {
    expect(pageMark(page({ hasXfa: true }), form, 'edit')).toBeNull()
  })

  test('no lock in any count says „gesperrt“ outside „Text ändern“, and „geschwärzt“ is said in both', () => {
    for (let total = 1; total <= 4; total++) for (let locked = 1; locked <= total; locked++)
      expect(pageMark(page(), { kind: 'paragraphs', locked, total }, 'edit')?.word).toBeNull()
    for (const mode of ['edit', 'sourceText'] as const) expect(pageMark(precise, one, mode)?.word).toBe('geschwärzt')
  })
})

describe('the thumbnail’s name says what the wordless lock means (T27.6)', () => {
  test('a page with the sign: the name says it, the reason stays in the description', () => {
    expect(railPageName(2, pageMark(page(), one, 'edit')!)).toBe('Seite 2, Text ändern: Absätze gesperrt')
  })

  test('a lock with a word, or none, leaves the name as the page number', () => {
    expect(railPageName(2, pageMark(page(), one, 'sourceText')!)).toBe('Seite 2')
    expect(railPageName(2, pageMark(precise, undefined, 'edit')!)).toBe('Seite 2')
    expect(railPageName(2, undefined)).toBe('Seite 2')
  })
})

describe('the notes of the rail beside each page', () => {
  const item = (key: string, pageIndex: number, y: number, kind: FoilItem['kind'] = 'textbox'): FoilItem =>
    ({ key, kind, pageIndex, at: { x: 0, y }, title: msg('pages.foilTextbox', key), detail: msg('pages.foilTextbox', key), target: { type: 'overlay', ids: [key] } })
  const pages = [page({ id: 'a' }), page({ id: 'b' }), precise]

  test('while editing: the count and places of the edits, a lock as a sign, a changed text without a place', () => {
    const notes = railNotes(pages, [item('t', 0, 842), item('u', 0, 421), item('r', 1, 400, 'retext')], new Map([['b', one]]), null)
    expect(notes.get(0)).toEqual({ edits: 2, places: [0, 0.5] })
    expect(notes.get(1)).toEqual({ edits: 1, mark: { word: null, text: pageMark(pages[1], one, 'edit')!.text } })
    expect(notes.get(2)).toEqual({ mark: pageMark(precise, undefined, 'edit') })
  })

  test('in „Text ändern“: the lock in words and the open changes with their places', () => {
    const notes = railNotes(pages, [], new Map([['b', one]]), [item('d', 1, 842, 'draft')])
    expect(notes.get(1)).toEqual({ mark: pageMark(pages[1], one, 'sourceText'), open: true, openPlaces: [0] })
    expect(notes.has(0)).toBe(false)
  })
})
