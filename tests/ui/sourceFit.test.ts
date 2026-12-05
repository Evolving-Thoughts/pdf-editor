import { expect, test } from 'vitest'
import { fitMessage, overflowShort, overflowTitle } from '../../src/ui/sourceFit'
import type { FitStatus } from '../../src/core/sourceText/inlineLayout'

const overflow = { kind: 'overflow', before: 3, after: 6, room: 1 } as FitStatus
const limit = { kind: 'limit', before: 3, after: 4, reason: 'Der Absatz würde über den Seitenrand hinausragen.' } as FitStatus

test('without the ways out, the head says the whole reason', () => {
  expect(fitMessage(overflow).text).toBe('Passt nicht · 6 Zeilen, Platz für 4: Der Text ist 2 Zeilen zu lang für den Platz darunter.')
  expect(fitMessage(limit).text).toBe('Passt nicht · Der Absatz würde über den Seitenrand hinausragen.')
})

test('while the ways out say why, the head only names the lines', () => {
  expect(overflowTitle(overflow)).toBe('Der Text ist 2 Zeilen zu lang für den Platz darunter.')
  expect(fitMessage(overflow, false, true)).toEqual({ tone: 'bad', text: 'Passt nicht · 6 Zeilen, Platz für 4' })
  expect(fitMessage(limit, false, true)).toEqual({ tone: 'bad', text: 'Passt nicht · 3 → 4 Zeilen' })
  expect(fitMessage({ kind: 'ok', before: 3, after: 3 } as FitStatus, false, true).text).toBe('Passt · 3 Zeilen')
})

test('the head and the ways out count the same lines: needed minus room is what is too long', () => {
  const status = { kind: 'overflow', before: 3, after: 7, room: 1 } as FitStatus
  const [, needed, room] = /(\d+) Zeilen, Platz für (\d+)/.exec(fitMessage(status, false, true).text)!.map(Number)
  expect(overflowTitle(status)).toBe(`Der Text ist ${needed - room} Zeilen zu lang für den Platz darunter.`)
})

test('the flag at a paragraph left open says it in a few words', () => {
  expect(overflowShort(overflow)).toBe('2 Zeilen zu lang')
  expect(overflowShort({ kind: 'overflow', before: 3, after: 5, room: 1 } as FitStatus)).toBe('eine Zeile zu lang')
  expect(overflowShort(limit)).toBe('Der Absatz würde über den Seitenrand hinausragen.')
})
