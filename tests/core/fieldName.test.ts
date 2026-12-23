import { expect, test } from 'vitest'
import { shortFieldName } from '../../src/core/fieldName'

test('a field named by its place shows its last part, any other name stays', () => {
  expect(shortFieldName('topmostSubform[0].Page2[0].Actionbuttons[0].Alle_Eingaben[0]')).toBe('Alle Eingaben')
  expect(shortFieldName('Kunde.Name_1')).toBe('Kunde.Name_1')
  expect(shortFieldName('[0]')).toBe('[0]')
})
