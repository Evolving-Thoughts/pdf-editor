// Cell values for table export (T26). A value only becomes a number when its
// spelling leaves no doubt. Everything else stays text and is marked for review.
import { msg, type Msg } from '../../i18n'

export type NumberLocale = 'de' | 'en'
export interface TableCell {
  text: string
  type: 'text' | 'number'
  /** Why a person should look at this cell. */
  note?: Msg
  /** A person chose text: another number format leaves the cell alone. */
  chosenText?: boolean
}

const AMBIGUOUS = msg('pages.cellAmbiguous')
const WRONG_FORMAT = msg('pages.cellWrongFormat')
const LONG_NUMBER = msg('pages.cellLongNumber')
const LEADING_ZERO = msg('pages.cellLeadingZero')
const FORMULA_LIKE = msg('pages.cellFormula')
/** Beyond this, spreadsheets round silently. */
const MAX_DIGITS = 15

const GROUP = { de: '.', en: ',' }, DECIMAL = { de: ',', en: '.' }

/** Parses one number strictly. Returns null when the text is not a number in this locale. */
export function parseNumber(text: string, locale: NumberLocale): number | null {
  const group = GROUP[locale] === '.' ? '\\.' : ',', decimal = DECIMAL[locale] === '.' ? '\\.' : ','
  const value = text.trim().replace(/−/g, '-')
  if (!new RegExp(`^[+-]?(\\d{1,3}(${group}\\d{3})+|\\d+)(${decimal}\\d+)?$`).test(value)) return null
  const number = Number(value.replaceAll(GROUP[locale], '').replace(DECIMAL[locale], '.'))
  return Number.isFinite(number) ? number : null
}

/** How a spreadsheet shows an amount: every decimal of the page, so nothing looks rounded. */
export interface AmountFormat { decimals: number; grouped: boolean; currency?: { text: string; before: boolean } }

const AMOUNT = /^([+−-]?)(?:([€$£])\s*|(EUR|USD|GBP|CHF)\s+)?([+−-]?)(\d[\d.,]*)([−-]?)(?:\s*([€$£])|\s+(EUR|USD|GBP|CHF))?([−-]?)$/

/** The digits of an amount with a currency or with its minus behind it; null for anything else, plain numbers included. */
function splitAmount(text: string): { digits: string; negative: boolean; currency?: AmountFormat['currency'] } | null {
  const match = AMOUNT.exec(text.trim())
  if (!match) return null
  const [, outer, symbolBefore, codeBefore, inner, digits, behind, symbolAfter, codeAfter, last] = match
  const before = symbolBefore ?? codeBefore, after = symbolAfter ?? codeAfter, signs = [outer, inner, behind, last].filter(Boolean)
  if ((before && after) || signs.length > 1 || (!before && !after && !behind)) return null
  return { digits, negative: signs.length === 1 && signs[0] !== '+', ...(before || after ? { currency: { text: (before ?? after)!, before: !!before } } : {}) }
}
const decimalsOf = (digits: string, locale: NumberLocale) => digits.split(DECIMAL[locale])[1]?.length ?? 0

/** A number as `parseNumber` reads it, or an amount („1.234,56 €“, „€ 12,00“, „1.234,56-“) with the format it needs. */
export function parseAmount(text: string, locale: NumberLocale): { value: number; format?: AmountFormat } | null {
  const plain = parseNumber(text, locale)
  if (plain !== null) return { value: plain }
  const amount = splitAmount(text), value = amount && parseNumber(amount.digits, locale)
  if (!amount || value === null) return null
  return {
    value: amount.negative ? -value : value,
    format: { decimals: decimalsOf(amount.digits, locale), grouped: value < 1000 || amount.digits.includes(GROUP[locale]), ...(amount.currency ? { currency: amount.currency } : {}) },
  }
}

/** Why the digits of a cell must not become a number, although they look like one. */
function doubt(digits: string): Msg | undefined {
  if (digits.replace(/\D/g, '').length > MAX_DIGITS) return LONG_NUMBER
  if (/^0\d/.test(digits)) return LEADING_ZERO
  // 1.234 and 1,234 read differently in German and English: one group, no decimals.
  return /^\d{1,3}[.,]\d{3}$/.test(digits) ? AMBIGUOUS : undefined
}

export function classifyCell(text: string, locale: NumberLocale): TableCell {
  const value = text.trim()
  if (!value) return { text: '', type: 'text' }
  const amount = splitAmount(value)
  // „12-“ may be a range or an ID: without a currency only decimals make the minus behind it one.
  if (amount && (amount.currency || (['de', 'en'] as const).some(format => parseNumber(amount.digits, format) !== null && decimalsOf(amount.digits, format)))) {
    const note = doubt(amount.digits) ?? (parseNumber(amount.digits, locale) === null ? WRONG_FORMAT : undefined)
    return note ? { text: value, type: 'text', note } : { text: value, type: 'number' }
  }
  const unsigned = value.replace(/^[+−-]/, '')
  if (/^\d/.test(unsigned)) {
    const note = doubt(unsigned)
    if (note) return { text: value, type: 'text', note }
    if (parseNumber(value, locale) !== null) return { text: value, type: 'number' }
    if (/^[\d.,\s]+$/.test(unsigned)) return { text: value, type: 'text', note: WRONG_FORMAT }
    return { text: value, type: 'text' }
  }
  if (/^[=+\-@]/.test(value)) return { text: value, type: 'text', note: FORMULA_LIKE }
  return { text: value, type: 'text' }
}

/** A person's explicit choice: accepted only when the value really is a number. */
export function asNumberCell(cell: TableCell, locale: NumberLocale): TableCell {
  return parseAmount(cell.text, locale) === null ? { text: cell.text, type: 'text', note: WRONG_FORMAT } : { text: cell.text, type: 'number' }
}

export const asTextCell = (text: string): TableCell => ({ text, type: 'text', chosenText: true })
