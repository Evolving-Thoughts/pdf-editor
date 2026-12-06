import { expect, test } from 'vitest'
import { substituteSuggestion } from '../../src/core/sourceText/substitute'

/** A font that has every character except the listed ones. */
const lacking = (...absent: string[]) => (text: string) => [...new Set(Array.from(text).filter(c => absent.includes(c)))]

test('ß becomes ss when the font lacks it', () => {
  expect(substituteSuggestion('Die Straße', ['ß'], lacking('ß'))).toEqual({ text: 'Die Strasse', swaps: [{ from: 'ß', to: 'ss', count: 1 }] })
})
test('typographic quotes become straight ones, dashes a hyphen, the ellipsis three dots', () => {
  expect(substituteSuggestion('„Haus“ – ‚so‘ …', ['„', '“', '–', '‚', '‘', '…'], lacking('„', '“', '–', '‚', '‘', '…'))?.text).toBe('"Haus" - \'so\' ...')
  expect(substituteSuggestion('A — B', ['—'], lacking('—'))?.swaps).toEqual([{ from: '—', to: '-', count: 1 }])
})
test('a stand-in the font lacks as well is skipped for the next one', () => {
  expect(substituteSuggestion('„Haus“', ['„', '“'], lacking('„', '“', '"'))?.text).toBe('\'Haus\'')
})
test('umlauts and special spaces fall back to their plain spelling', () => {
  expect(substituteSuggestion('Grüße aus Köln', ['ü', 'ß', ' ', 'ö'], lacking('ü', 'ß', ' ', 'ö'))?.text).toBe('Gruesse aus Koeln')
})
test('no suggestion when one missing character has no stand-in the font has', () => {
  expect(substituteSuggestion('Ω und ß', ['Ω', 'ß'], lacking('Ω', 'ß'))).toBeNull()
  expect(substituteSuggestion('Straße', ['ß'], lacking('ß', 's'))).toBeNull()
})
