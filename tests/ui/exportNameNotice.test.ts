import { expect, test } from 'vitest'
import { checkExportName, MAX_NAME_LENGTH } from '../../src/core/exportName'
import { nameNotice } from '../../src/ui/exportNameNotice'
import { setLocale } from '../../src/i18n'

const suggestion = 'folie-bearbeitet.pdf'
const typing = (input: string) => nameNotice({ kind: 'typing', checked: checkExportName(input, suggestion) })
const settled = (input: string) => nameNotice({ kind: 'settled', checked: checkExportName(input, suggestion) })

test('while typing, refused characters are named at once together with the name the file will get (T26.11)', () => {
  expect(typing('Vertrag: final/')).toBe('„:“ und „/“ sind in Dateinamen nicht erlaubt. Die Datei heißt „Vertrag final.pdf“.')
  expect(typing('Vertrag?')).toBe('„?“ ist in Dateinamen nicht erlaubt. Die Datei heißt „Vertrag.pdf“.')
})

test('while typing, a clean name, an empty field and expected trims say nothing', () => {
  expect(typing('Vertrag final')).toBe('')
  expect(typing('')).toBe('')
  expect(typing('Vertrag ')).toBe('')
  expect(typing('Akte...')).toBe('')
})

test('tidied dashes are said only when no character was refused', () => {
  expect(typing('Akte -- Kopie')).toBe('Doppelte Striche und Striche neben Leerzeichen fallen weg. Die Datei heißt „Akte Kopie.pdf“.')
  expect(typing('Akte: -- Kopie')).toBe('„:“ ist in Dateinamen nicht erlaubt. Die Datei heißt „Akte Kopie.pdf“.')
})

test('line breaks and a long name are said while typing', () => {
  expect(typing('Zeile\neins')).toBe('Zeilenumbrüche und Tabulatoren sind in Dateinamen nicht erlaubt. Die Datei heißt „Zeile-eins.pdf“.')
  expect(typing('a'.repeat(MAX_NAME_LENGTH))).toMatch(new RegExp(`^Der Name ist zu lang und wird auf ${MAX_NAME_LENGTH} Zeichen gekürzt\\. Die Datei heißt „a+\\.pdf“\\.$`))
})

test('after leaving the field, what was changed is said in the past and the fallback is explained', () => {
  expect(settled('Vertrag: final/')).toBe('„:“ und „/“ sind in Dateinamen nicht erlaubt und wurden ersetzt.')
  expect(settled('Akte -- Kopie')).toBe('Doppelte Striche und Striche neben Leerzeichen wurden entfernt.')
  expect(settled('')).toBe('Das Feld war leer, deshalb steht wieder der Vorschlag darin.')
  expect(settled('?*')).toBe('Vom Namen blieb nichts Brauchbares übrig, deshalb steht wieder der Vorschlag darin.')
  expect(settled('Vertrag')).toBe('')
})

test('in English the notice names the characters with English quotes', () => {
  setLocale('en')
  try {
    expect(typing('Vertrag: final/')).toBe('“:” and “/” are not allowed in file names. The file will be called “Vertrag final.pdf”.')
    expect(settled('')).toBe('The field was empty, so the suggestion is back in it.')
  } finally { setLocale('de') }
})
