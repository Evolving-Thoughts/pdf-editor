import { expect, test } from 'vitest'
import { fileNameParts } from '../../src/ui/fileNameParts'

const joined = (name: string) => { const { head, tail } = fileNameParts(name); return head + tail }

test('a long name keeps its end and the extension; the start is what gets shortened', () => {
  expect(fileNameParts('Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig.pdf'))
    .toEqual({ head: 'Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 ', tail: 'endgültig.pdf' })
  expect(fileNameParts('Steuerbescheid_2025_Einkommensteuer_final_v3.pdf'))
    .toEqual({ head: 'Steuerbescheid_2025_Einkommensteuer_', tail: 'final_v3.pdf' })
})

test('without a word break near the end the last characters stay', () => {
  expect(fileNameParts('Rechnungsnummerzweitausendsechsundzwanzig.pdf'))
    .toEqual({ head: 'Rechnungsnummerzweitausendsechsund', tail: 'zwanzig.pdf' })
})

test('short names stay in one piece', () => {
  expect(fileNameParts('zweiseitig.pdf')).toEqual({ head: '', tail: 'zweiseitig.pdf' })
  expect(fileNameParts('a.pdf')).toEqual({ head: '', tail: 'a.pdf' })
})

test('other or missing extensions, and the parts always give the whole name back', () => {
  expect(fileNameParts('Scan vom Arbeitsamt Bescheid Januar.PDF').tail).toBe('Januar.PDF')
  expect(fileNameParts('Ohne Endung aber mit sehr langem Namen').tail).toBe(' langem Namen'.trimStart())
  for (const name of ['Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig.pdf', 'x', '', '.pdf', 'Ohne Endung aber mit sehr langem Namen'])
    expect(joined(name)).toBe(name)
})
