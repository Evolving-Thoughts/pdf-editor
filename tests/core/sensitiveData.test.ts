import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  ibanRest, icaoCheckDigit, ID_CHARS, luhn, socialSecurityCheckDigit, taxIdCheckDigit,
  validCard, validIban, validIdNumber, validSocialSecurity, validTaxId,
} from '../../src/core/sensitive/checkDigits'
import { findSensitive, parseNames, type SensitiveKind } from '../../src/core/sensitive/sensitiveData'
import type { SearchFragment } from '../../src/core/search'

const digits = (min: number, max = min) => fc.array(fc.integer({ min: 0, max: 9 }), { minLength: min, maxLength: max }).map(list => list.join(''))

/** A German IBAN with the right check digits. */
const iban = digits(18).map(account => {
  const check = 98 - ibanRest(`DE00${account}`)
  return `DE${String(check).padStart(2, '0')}${account}`
})
/** A Visa number with its Luhn digit. */
const card = digits(14).map(body => {
  const head = `4${body}`
  for (let d = 0; d <= 9; d++) if (luhn(head + d)) return head + d
  throw new Error('no Luhn digit')
})
/** Ten digits, the first not 0, exactly one digit twice, then the check digit. */
const taxId = fc.shuffledSubarray([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], { minLength: 9, maxLength: 9 })
  .chain(nine => fc.integer({ min: 0, max: 8 }).map(twice => [...nine, nine[twice]]))
  .chain(ten => fc.shuffledSubarray(ten, { minLength: 10, maxLength: 10 }))
  .filter(ten => ten[0] !== 0)
  .map(ten => { const head = ten.join(''); return head + taxIdCheckDigit(head) })
const socialSecurity = fc.record({
  area: fc.integer({ min: 2, max: 89 }), day: fc.integer({ min: 1, max: 31 }), month: fc.integer({ min: 1, max: 12 }), year: fc.integer({ min: 0, max: 99 }),
  letter: fc.integer({ min: 0, max: 25 }), serial: fc.integer({ min: 0, max: 99 }),
}).map(({ area, day, month, year, letter, serial }) => {
  const two = (n: number) => String(n).padStart(2, '0')
  const head = `${two(area)}${two(day)}${two(month)}${two(year)}${String.fromCharCode(65 + letter)}${two(serial)}`
  return head + socialSecurityCheckDigit(head)
})
const idNumber = fc.tuple(fc.constantFrom(...'CFGHJKLMNPRTVWXYZ'), fc.array(fc.constantFrom(...ID_CHARS), { minLength: 8, maxLength: 8 }), fc.integer({ min: 1, max: 8 }), fc.integer({ min: 0, max: 9 }))
  .map(([first, rest, at, digit]) => { rest[at - 1] = String(digit); const head = first + rest.join(''); return head + icaoCheckDigit(head) })

/** The number with one digit replaced by another digit. */
const oneDigitOff = (valid: fc.Arbitrary<string>) => valid.chain(value => {
  const places = [...value].flatMap((char, index) => /\d/.test(char) ? [index] : [])
  return fc.tuple(fc.constantFrom(...places), fc.integer({ min: 1, max: 9 })).map(([at, step]) =>
    value.slice(0, at) + String((Number(value[at]) + step) % 10) + value.slice(at + 1))
})

describe('check digits (property)', () => {
  const cases: [string, fc.Arbitrary<string>, (value: string) => boolean][] = [
    ['IBAN (modulo 97)', iban, validIban],
    ['card number (Luhn)', card, validCard],
    ['Steuer-ID (ISO 7064)', taxId, validTaxId],
    ['Sozialversicherungsnummer', socialSecurity, validSocialSecurity],
    ['Ausweis- und Passnummer (ICAO 9303)', idNumber, validIdNumber],
  ]
  for (const [name, valid, check] of cases) {
    it(`${name}: a valid number is accepted, one changed digit is not`, () => {
      fc.assert(fc.property(valid, value => check(value)))
      fc.assert(fc.property(oneDigitOff(valid), value => !check(value)))
    })
  }

  it('known examples', () => {
    expect(validIban('DE89370400440532013000')).toBe(true)
    expect(validIban('DE89370400440532013001')).toBe(false)
    expect(validCard('4111111111111111')).toBe(true)
    expect(validTaxId('86095742719')).toBe(true)
  })
})

/** One line per entry, 12 points high, lines 20 apart; characters 6 points wide. */
function page(lines: string[]): SearchFragment[] {
  return lines.map((text, index) => {
    const top = 50 + index * 20, width = text.length * 6
    return { text, quad: [{ x: 40, y: top }, { x: 40 + width, y: top }, { x: 40 + width, y: top + 12 }, { x: 40, y: top + 12 }], breakAfter: true }
  })
}

describe('findSensitive', () => {
  const lines = [
    'Name: Max Mustermann',
    'Geburtsdatum: 01.02.1980',
    'Anschrift: Hauptstraße 5, 60311 Frankfurt am Main',
    'IBAN DE89 3704 0044 0532 0130 00 BIC COBADEFFXXX',
    'Karte 4111 1111 1111 1111, Steuer-ID 86095742719',
    `SV-Nummer ${'65170839J00'}${socialSecurityCheckDigit('65170839J00')}, Ausweis L01X00T47${icaoCheckDigit('L01X00T47')}`,
    'E-Mail max@example.de, Telefon +49 69 12345678',
    'Kundennummer: 12-345-678',
    'Herr Mustermann wurde am 3. März 2021 gehört.',
    'Vertragsbeginn 2021-04-01',
  ]
  const result = findSensitive([{ pageIndex: 0, fragments: page(lines) }, { pageIndex: 1, fragments: [] }], ['Max Mustermann'])
  const found = (kind: SensitiveKind) => result.hits.filter(hit => hit.kind === kind).map(hit => hit.text)

  it('finds every kind in a test document, and nothing twice', () => {
    expect(found('iban')).toEqual(['DE89 3704 0044 0532 0130 00'])
    expect(found('bic')).toEqual(['COBADEFFXXX'])
    expect(found('card')).toEqual(['4111 1111 1111 1111'])
    expect(found('taxId')).toEqual(['86095742719'])
    expect(found('socialSecurity')).toHaveLength(1)
    expect(found('idNumber')).toHaveLength(1)
    expect(found('email')).toEqual(['max@example.de'])
    expect(found('phone')).toEqual(['+49 69 12345678'])
    expect(found('date')).toEqual(['01.02.1980', '3. März 2021', '2021-04-01'])
    expect(found('street')).toEqual(['Hauptstraße 5'])
    expect(found('postcode')).toEqual(['60311 Frankfurt am Main'])
    expect(found('labeled')).toEqual(['12-345-678'])
    expect(found('name')).toEqual(['Max Mustermann', 'Mustermann'])
    for (const [i, a] of result.hits.entries()) for (const b of result.hits.slice(i + 1)) expect(a.pageIndex === b.pageIndex && a.text === b.text && a.kind === b.kind).toBe(false)
  })

  it('names a page without text, for „Text erkennen“', () => {
    expect(result.blankPages).toEqual([1])
  })

  it('gives each hit the polygon of its own characters', () => {
    const hit = result.hits.find(h => h.kind === 'email')!
    const start = lines[6].indexOf('max@'), end = start + 'max@example.de'.length
    expect(hit.polygons).toHaveLength(1)
    expect(hit.polygons[0][0].x).toBeCloseTo(40 + start * 6)
    expect(hit.polygons[0][1].x).toBeCloseTo(40 + end * 6)
  })

  it('takes a labelled value up to the next label on the same line', () => {
    const { hits } = findSensitive([{ pageIndex: 0, fragments: page(['Name: Erika Musterfrau Geburtsort: Köln', 'geb. Gabler, verheiratet']) }])
    expect(hits.filter(hit => hit.kind === 'labeled').map(hit => hit.text)).toEqual(['Erika Musterfrau', 'Köln', 'Gabler'])
  })

  it('leaves numbers without a valid check digit and plain capitals alone', () => {
    const { hits } = findSensitive([{ pageIndex: 0, fragments: page(['DE89 3704 0044 0532 0130 01', 'Karte 4111 1111 1111 1112', 'PERSONAL MITTEILUNG', 'Preis 12345 Euro']) }])
    expect(hits).toEqual([])
  })

  it('finds names only when given, in any case and across a line break', () => {
    const fragments = page(['bei MUSTERMANN und', 'Max', 'Mustermann'])
    expect(findSensitive([{ pageIndex: 0, fragments }]).hits).toEqual([])
    expect(findSensitive([{ pageIndex: 0, fragments }], ['Max Mustermann']).hits.map(hit => hit.text)).toEqual(['MUSTERMANN', 'Max Mustermann'])
  })

  it('reads the names field: commas, semicolons and lines, repeats once', () => {
    expect(parseNames('Max Mustermann, Erika  Musterfrau;\nmax mustermann\n')).toEqual(['Max Mustermann', 'Erika Musterfrau'])
  })
})
