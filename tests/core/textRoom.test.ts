import { expect, test } from 'vitest'
import { roomLeft, roomMessage } from '../../src/core/sourceText/textRoom'

const para = { room: 2, before: 3, after: 3, single: false, width: 400, lastFree: 100, charWidth: 5 }

test('free lines below plus the rest of the last line, in characters of this paragraph', () => {
  expect(roomLeft(para)).toEqual({ lines: 2, chars: 180 })
})

test('lines the text already took from the free space are no longer free', () => {
  expect(roomLeft({ ...para, after: 4, lastFree: 0 })).toEqual({ lines: 1, chars: 80 })
})

test('a shorter text frees its lines again', () => {
  expect(roomLeft({ ...para, after: 2, lastFree: 0 })).toEqual({ lines: 3, chars: 240 })
})

test('more lines than room: nothing is left', () => {
  expect(roomLeft({ ...para, after: 6 })).toEqual({ lines: 0, chars: 0 })
})

test('a single line only grows to the right', () => {
  expect(roomLeft({ ...para, single: true, before: 1, after: 1, lastFree: 52 })).toEqual({ lines: 0, chars: 10 })
})

test('the message says lines and characters honestly as an estimate', () => {
  expect(roomMessage({ lines: 1, chars: 43 })).toBe('Noch etwa 1 Zeile Platz · ca. 40 Zeichen')
  expect(roomMessage({ lines: 3, chars: 247 })).toBe('Noch etwa 3 Zeilen Platz · ca. 245 Zeichen')
  expect(roomMessage({ lines: 0, chars: 12 })).toBe('Kein Platz für weitere Zeilen · ca. 12 Zeichen in dieser Zeile')
  expect(roomMessage({ lines: 0, chars: 0 })).toBe('Kein Platz für weitere Zeilen oder Zeichen')
})
