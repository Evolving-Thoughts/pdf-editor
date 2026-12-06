import { expect, test } from 'vitest'
import { fileNameParts, nameFit, shortenStart } from '../../src/ui/fileNameParts'

const joined = (name: string) => { const { head, word, extension } = fileNameParts(name); return head + word + extension }

test('a long name keeps its last word and the extension; the start is what gets shortened', () => {
  expect(fileNameParts('Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig.pdf'))
    .toEqual({ head: 'Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 ', word: 'endgültig', extension: '.pdf' })
  expect(fileNameParts('Steuerbescheid_2025_Einkommensteuer_final_v3.pdf'))
    .toEqual({ head: 'Steuerbescheid_2025_Einkommensteuer_', word: 'final_v3', extension: '.pdf' })
})

test('a long last word stays whole, never a piece of it (T24.7: „…hrieben.pdf“)', () => {
  expect(fileNameParts('Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig unterschrieben.pdf'))
    .toEqual({ head: 'Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig ', word: 'unterschrieben', extension: '.pdf' })
})

test('without any word break only the extension stays at the end', () => {
  expect(fileNameParts('Rechnungsnummerzweitausendsechsundzwanzig.pdf'))
    .toEqual({ head: 'Rechnungsnummerzweitausendsechsundzwanzig', word: '', extension: '.pdf' })
})

test('short names stay in one piece', () => {
  expect(fileNameParts('zweiseitig.pdf')).toEqual({ head: '', word: 'zweiseitig', extension: '.pdf' })
  expect(fileNameParts('a.pdf')).toEqual({ head: '', word: 'a', extension: '.pdf' })
})

test('other or missing extensions, and the parts always give the whole name back', () => {
  expect(fileNameParts('Scan vom Arbeitsamt Bescheid Januar.PDF')).toMatchObject({ word: 'Januar', extension: '.PDF' })
  expect(fileNameParts('Ohne Endung aber mit sehr langem Namen')).toMatchObject({ word: 'langem Namen', extension: '' })
  for (const name of ['Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig unterschrieben.pdf', 'x', '', '.pdf', 'Ohne Endung aber mit sehr langem Namen', 'Datei_.pdf'])
    expect(joined(name)).toBe(name)
})

test('the last word shows only beside at least ten characters of the start; otherwise the start runs into „…“ before „.pdf“', () => {
  const sizes = { stem: 400, word: 60, extension: 25, minHead: 85 }
  expect(nameFit(500, sizes)).toBe('whole')
  expect(nameFit(425, sizes)).toBe('whole')
  expect(nameFit(424, sizes)).toBe('word')
  expect(nameFit(170, sizes)).toBe('word')
  expect(nameFit(169, sizes)).toBe('start')
  expect(nameFit(100, { ...sizes, word: 0 })).toBe('start')
})

test('the shortened start ends right at „…“, so no gap opens before the last word or „.pdf“ (T25.6)', () => {
  const width = (text: string) => text.length * 7
  expect(shortenStart('Mietvertrag Wohnung', 200, width)).toBe('Mietvertrag Wohnung')
  // 70 px: nine characters and the ellipsis.
  expect(shortenStart('Mietvertrag Wohnung', 70, width)).toBe('Mietvertr…')
  // A break before the cut is not kept as a space in front of „…“.
  expect(shortenStart('Mietvertrag Wohnung', 91, width)).toBe('Mietvertrag…')
  expect(width(shortenStart('Mietvertrag Wohnung Gartenstraße', 120, width))).toBeLessThanOrEqual(120)
  expect(shortenStart('Mietvertrag', 5, width)).toBe('…')
})
