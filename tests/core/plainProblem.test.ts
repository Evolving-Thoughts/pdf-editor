import { describe, expect, test } from 'vitest'
import { plainProblem } from '../../src/core/plainProblem'
import { msg, setLocale } from '../../src/i18n'

describe('plainProblem (T26.14)', () => {
  const after = 'Es wurde nichts geschwärzt.'
  test('a deep technical reason becomes an everyday sentence; the reason itself waits under „Mehr dazu“', () => {
    expect(plainProblem('Type3-Schrift ohne CharProcs.', after)).toEqual({
      text: 'Eine Schrift in dieser PDF ist so gebaut, dass die App sie nicht sicher verarbeiten kann. Es wurde nichts geschwärzt.',
      more: 'Type3-Schrift ohne CharProcs.',
    })
    expect(plainProblem('CID-Schrift mit Type1-Programm.', after).text).toMatch(/^Eine Schrift in dieser PDF/)
    expect(plainProblem('Ein Datenstrom ist nicht lesbar.', after).text).toBe('Ein Teil der PDF-Daten ist beschädigt oder ungewöhnlich gespeichert. Es wurde nichts geschwärzt.')
    expect(plainProblem('XFA-Formulare werden bei Seitenoperationen noch nicht unterstützt.', after).text).toMatch(/^Diese PDF enthält eine Formularart/)
  })
  test('a programming error is never shown as it is', () => {
    const problem = plainProblem("Cannot read properties of undefined (reading 'x')", 'Es wurde keine Datei gespeichert.')
    expect(problem).toEqual({ text: 'Etwas Unerwartetes ist passiert. Es wurde keine Datei gespeichert.', more: "Cannot read properties of undefined (reading 'x')" })
  })
  test('a sentence written for people stays as it is', () => {
    const plain = 'Die Schwärzung konnte nicht angewendet werden. Der Stand bleibt unverändert.'
    expect(plainProblem(plain, after)).toEqual({ text: plain, more: null })
    expect(plainProblem('Bitte ein Export-Passwort eingeben.', after)).toEqual({ text: 'Bitte ein Export-Passwort eingeben.', more: null })
  })
  test('an empty reason says what happened anyway', () => {
    expect(plainProblem('', after)).toEqual({ text: 'Etwas Unerwartetes ist passiert. Es wurde nichts geschwärzt.', more: null })
  })
  test('a core text is sorted by its German wording and said in the chosen language', () => {
    expect(plainProblem(msg('export.mixedOverlap'), after).text).toMatch(/^Ein schwarzer und ein weißer Bereich/)
    setLocale('en')
    try {
      expect(plainProblem(msg('export.mixedOverlap'), 'Nothing was redacted.')).toEqual({ text: 'A black and a white area overlap. Please move them so they do not overlap, or give both the same fill.', more: null })
      expect(plainProblem('Type3-Schrift ohne CharProcs.', 'Nothing was redacted.').text).toBe('A font in this PDF is built in a way the app cannot process safely. Nothing was redacted.')
    } finally { setLocale('de') }
  })
})
