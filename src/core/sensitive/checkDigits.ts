// Check digits of the numbers „Sensible Daten finden“ looks for (T39.5). A number counts only when its check digit fits,
// so a random row of digits is rarely taken for one. Framework-free (ADR-004).

const digitsOf = (text: string) => [...text].map(Number)

/** Lengths of the IBAN in the countries a German-speaking user meets most; other countries only need 15 to 34 characters. */
const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  DE: 22, AT: 20, CH: 21, LI: 21, LU: 20, NL: 18, BE: 16, FR: 27, IT: 27, ES: 24, PT: 25, GB: 22, IE: 22, DK: 18, SE: 24,
  NO: 15, FI: 18, PL: 28, CZ: 24, SK: 24, HU: 28, SI: 19, HR: 21, GR: 27, RO: 24, BG: 22, EE: 20, LV: 21, LT: 20, MT: 31, CY: 28,
}

/** IBAN without spaces, upper case: country, two check digits, account; modulo 97 of the rearranged number is 1 (ISO 13616). */
export function validIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false
  const expected = IBAN_LENGTHS[iban.slice(0, 2)]
  if (expected !== undefined && iban.length !== expected) return false
  return ibanRest(iban) === 1
}

/** Modulo 97 of the IBAN with its first four characters moved to the end and letters as 10 … 35. */
export function ibanRest(iban: string): number {
  let rest = 0
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    const value = /\d/.test(char) ? char : String(char.charCodeAt(0) - 55)
    for (const digit of value) rest = (rest * 10 + Number(digit)) % 97
  }
  return rest
}

/** Luhn: from the right, every second digit doubled (minus 9 above 9); the sum ends in 0. */
export function luhn(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false
  let sum = 0
  digitsOf(digits).reverse().forEach((digit, index) => {
    const value = index % 2 ? digit * 2 : digit
    sum += value > 9 ? value - 9 : value
  })
  return sum % 10 === 0
}

/** Card number: 13 to 19 digits of a known issuer (Visa, Mastercard, American Express, Discover, JCB, Maestro), Luhn. */
export function validCard(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false
  const length = digits.length
  const issuer = /^3[47]/.test(digits) ? length === 15
    : /^4/.test(digits) ? [13, 16, 19].includes(length)
      : /^(5[1-5]|2[2-7])/.test(digits) ? length === 16
        : /^(35|5[06-8]|6)/.test(digits) ? length >= 16
          : false
  return issuer && luhn(digits)
}

/** Steuer-ID (Steuerliche Identifikationsnummer): 11 digits, the first not 0; in the first ten exactly one digit occurs twice
 *  or three times (three times never in a row), the others at most once; check digit by ISO 7064 MOD 11,10. */
export function validTaxId(digits: string): boolean {
  if (!/^[1-9]\d{10}$/.test(digits)) return false
  const head = digits.slice(0, 10), counts = new Map<string, number>()
  for (const digit of head) counts.set(digit, (counts.get(digit) ?? 0) + 1)
  const repeated = [...counts.values()].filter(count => count > 1)
  if (repeated.length !== 1 || repeated[0] > 3) return false
  if (repeated[0] === 3 && /(\d)\1\1/.test(head)) return false
  return taxIdCheckDigit(head) === Number(digits[10])
}

/** ISO 7064 MOD 11,10 over the first ten digits of a Steuer-ID. */
export function taxIdCheckDigit(head: string): number {
  let product = 10
  for (const digit of digitsOf(head)) {
    let sum = (digit + product) % 10
    if (sum === 0) sum = 10
    product = (sum * 2) % 11
  }
  const check = 11 - product
  return check === 10 ? 0 : check
}

/** Rentenversicherungsnummer (Sozialversicherungsnummer): area (2 digits), birth date DDMMYY, the first letter of the birth
 *  name, serial (2 digits), check digit. The letter stands for its place in the alphabet (two digits); the twelve digits are
 *  weighed 2 1 2 5 7 1 2 1 2 1 2 1, the cross sums of the products added, modulo 10. */
export function validSocialSecurity(number: string): boolean {
  const match = /^(\d{2})(\d{2})(\d{2})(\d{2})([A-Z])(\d{2})(\d)$/.exec(number)
  if (!match) return false
  const [, area, day, month] = match
  // The day may be raised by 50 when the serial numbers of that date were used up.
  const dayValue = Number(day) % 50
  if (Number(area) < 2 || Number(month) < 1 || Number(month) > 12 || dayValue < 1 || dayValue > 31) return false
  return socialSecurityCheckDigit(number.slice(0, 11)) === Number(number[11])
}

export function socialSecurityCheckDigit(head: string): number {
  const letter = String(head.charCodeAt(8) - 64).padStart(2, '0')
  const digits = digitsOf(head.slice(0, 8) + letter + head.slice(9, 11))
  const weights = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1]
  const sum = digits.reduce((total, digit, index) => {
    const product = digit * weights[index]
    return total + Math.floor(product / 10) + (product % 10)
  }, 0)
  return sum % 10
}

/** The characters German ID cards and passports use for their number (no vowels, no B, D, Q, S). */
export const ID_CHARS = 'CFGHJKLMNPRTVWXYZ0123456789'

/** ICAO 9303 check digit: digits as they are, A = 10 … Z = 35, weights 7 3 1 repeating, modulo 10. */
export function icaoCheckDigit(text: string): number {
  const weights = [7, 3, 1]
  let sum = 0
  ;[...text].forEach((char, index) => {
    const value = /\d/.test(char) ? Number(char) : char.charCodeAt(0) - 55
    sum += value * weights[index % 3]
  })
  return sum % 10
}

/** Number of a German Personalausweis or Reisepass with its check digit: nine characters from `ID_CHARS`, starting with a
 *  letter and holding at least one digit after it, then the check digit. Only then is it safe enough to suggest. */
export function validIdNumber(number: string): boolean {
  if (!/^[CFGHJKLMNPRTVWXYZ][CFGHJKLMNPRTVWXYZ0-9]{8}\d$/.test(number) || !/\d/.test(number.slice(1, 9))) return false
  return icaoCheckDigit(number.slice(0, 9)) === Number(number[9])
}
