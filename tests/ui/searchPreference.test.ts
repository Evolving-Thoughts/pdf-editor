import { expect, test } from 'vitest'
import { loadWholeWords, saveWholeWords, WHOLE_WORDS_KEY } from '../../src/ui/searchPreference'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('„Nur ganze Wörter“ starts off and is remembered on this device', () => {
  const storage = memory()
  expect(loadWholeWords(storage)).toBe(false)
  saveWholeWords(storage, true)
  expect(storage.getItem(WHOLE_WORDS_KEY)).toBe('on')
  expect(loadWholeWords(storage)).toBe(true)
  saveWholeWords(storage, false)
  expect(loadWholeWords(storage)).toBe(false)
})

test('a refusing browser keeps searching normally', () => {
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') } }
  expect(loadWholeWords(broken)).toBe(false)
  expect(() => saveWholeWords(broken, true)).not.toThrow()
  expect(loadWholeWords(undefined)).toBe(false)
})
