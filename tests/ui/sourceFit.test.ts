import { expect, test } from 'vitest'
import { fitMessage, overflowTitle } from '../../src/ui/sourceFit'
import type { FitStatus } from '../../src/core/sourceText/inlineLayout'

const overflow = { kind: 'overflow', before: 3, after: 6, room: 1 } as FitStatus
const limit = { kind: 'limit', before: 3, after: 4, reason: 'Der Absatz würde die Seiten- oder Zuschnittgrenze überschreiten.' } as FitStatus

test('without the ways out, the head says the whole reason', () => {
  expect(fitMessage(overflow).text).toBe('Passt nicht · 3 → 6 Zeilen: Der Text ist 2 Zeilen zu lang für den Platz darunter.')
  expect(fitMessage(limit).text).toBe('Passt nicht · Der Absatz würde die Seiten- oder Zuschnittgrenze überschreiten.')
})

test('while the ways out say why, the head only names the lines', () => {
  expect(overflowTitle(overflow)).toBe('Der Text ist 2 Zeilen zu lang für den Platz darunter.')
  expect(fitMessage(overflow, false, true)).toEqual({ tone: 'bad', text: 'Passt nicht · 3 → 6 Zeilen' })
  expect(fitMessage(limit, false, true)).toEqual({ tone: 'bad', text: 'Passt nicht · 3 → 4 Zeilen' })
  expect(fitMessage({ kind: 'ok', before: 3, after: 3 } as FitStatus, false, true).text).toBe('Passt · 3 Zeilen')
})
