import { expect, test } from 'vitest'
import { fileNameParts, shortenName, shortenStart } from '../../src/ui/fileNameParts'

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

/** Seven pixels a character, „…“ included. */
const seven = (text: string) => Array.from(text).length * 7
const shown = (name: string, room: number) => { const parts = shortenName(name, room, seven); return { ...parts, text: parts.head + parts.word + parts.extension } }
const LONG = 'Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig.pdf'

test('a name that fits stays whole', () => {
  expect(shown(LONG, 7 * 66)).toMatchObject({ fit: 'whole', text: LONG })
})

test('with room for a readable start and the last word: the start is shortened in front of the last word (T24.7)', () => {
  // Ten characters of the start, „…“, the space, „endgültig“ and „.pdf“: 25 characters.
  expect(shown(LONG, 7 * 25)).toMatchObject({ fit: 'word', head: 'Mietvertra… ', word: 'endgültig', extension: '.pdf' })
  expect(shown(LONG, 7 * 30).text).toBe('Mietvertrag Woh… endgültig.pdf')
})

test('with less room the start goes and the last words stay, as many whole words as fit (T26.11: „…Wohnung Garten.pdf“)', () => {
  expect(shown(LONG, 7 * 24)).toMatchObject({ fit: 'end', head: '…', word: '2026 endgültig', extension: '.pdf' })
  expect(shown(LONG, 7 * 19).text).toBe('…2026 endgültig.pdf')
  expect(shown(LONG, 7 * 18).text).toBe('…endgültig.pdf')
  expect(shown(LONG, 7 * 14).text).toBe('…endgültig.pdf')
  expect(shown('Mietvertrag Wohnung Garten.pdf', 7 * 20).text).toBe('…Wohnung Garten.pdf')
})

test('when it gets tight „.pdf“ goes first (it stays in the tooltip), never the last word', () => {
  expect(shown(LONG, 7 * 13)).toMatchObject({ fit: 'bare', head: '…', word: 'endgültig', extension: '' })
  expect(shown(LONG, 7 * 10).text).toBe('…endgültig')
})

test('never „….pdf“: without room for the last word the start is shown, without the extension', () => {
  for (let room = 7; room < 7 * 66; room += 7) expect(shown(LONG, room).text).not.toMatch(/…\.pdf$/)
  expect(shown(LONG, 7 * 9)).toMatchObject({ fit: 'start', head: 'Mietvert…', word: '', extension: '' })
  expect(shown('Rechnungsnummerzweitausendsechsundzwanzig.pdf', 7 * 20)).toMatchObject({ fit: 'start', head: 'Rechnungsnummerzwei…', extension: '' })
})

test('every shortened name fits its room', () => {
  for (const name of [LONG, 'Steuerbescheid_2025_Einkommensteuer_final_v3.pdf', 'Mietvertrag Weber-Hoffmann final.pdf', 'Rechnungsnummerzweitausendsechsundzwanzig.pdf'])
    for (let room = 14; room < 600; room += 13) expect(seven(shown(name, room).text)).toBeLessThanOrEqual(room)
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
