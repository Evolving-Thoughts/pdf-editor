// Core module: drop-downs and lists of a PDF. Each entry has a value for the file and a text for the reader (/Opt pairs,
// PDF 32000 12.7.4.4); pdf-lib writes the text as the value.
import { PDFArray, PDFDropdown, PDFHexString, PDFName, PDFNumber, PDFOptionList, PDFString, type PDFField } from 'pdf-lib'
import { optionValue, type FieldOption } from '../forms'
import { drawableText } from '../plainText'

export type ChoiceField = PDFDropdown | PDFOptionList
export const isChoiceField = (field: PDFField): field is ChoiceField => field instanceof PDFDropdown || field instanceof PDFOptionList

interface ChoiceOption extends FieldOption {
  /** The value as the file writes it. */
  written: PDFString | PDFHexString
  /** Another entry has the same value: only its place in the list (/I) tells them apart. */
  shared: boolean
}

export function choiceOptions(field: ChoiceField): ChoiceOption[] {
  const raw = field.acroField.getOptions().map(({ value, display }) => ({ written: value, text: value.decodeText(), label: (display ?? value).decodeText() }))
  const labels = new Set(raw.map(({ label }) => label)), taken = new Set(raw.map(({ text }) => text)), seen = new Set<string>()
  return raw.map(({ written, text, label }, index) => {
    let value = text
    // A value that reads like another entry's text („1“ for the text „2“ beside „2“ for „3“) would be taken for that entry when typed.
    if (seen.has(text) || (text && text !== label && labels.has(text))) {
      value = label
      for (let number = index + 1; taken.has(value) || (value !== label && labels.has(value)); number++) value = `${label} (${number})`
    }
    seen.add(text); taken.add(value)
    return { value, label, written, shared: raw.some((other, at) => at !== index && other.text === text) }
  })
}

/** The entries the file has chosen, by value; text that is no entry (an editable list) as it is. */
export function chosenValues(field: ChoiceField, options: readonly ChoiceOption[]): string[] {
  const values = field.acroField.getValues().map(value => value.decodeText())
  const places = field.acroField.dict.lookup(PDFName.of('I'))
  if (places instanceof PDFArray && places.size() === values.length) {
    const at = places.asArray().map(place => place instanceof PDFNumber ? options[place.asNumber()] : undefined).filter(option => !!option)
    // Stale places, left by a program that changed only the value, are ignored.
    if (at.length === values.length && at.map(option => option.written.decodeText()).sort().join('\0') === [...values].sort().join('\0')) return at.map(option => option.value)
  }
  return values.map(value => options.find(option => option.written.decodeText() === value)?.value ?? optionValue(options, value))
}

export function writeChoice(field: ChoiceField, entered: string | string[]) {
  const options = choiceOptions(field), { dict } = field.acroField
  const wanted = Array.isArray(entered) ? entered : entered || options.some(option => option.value === '') ? [entered] : []
  const places = wanted.map(value => options.findIndex(option => option.value === value)), known = places.every(place => place >= 0)
  if (known) places.sort((a, b) => a - b)
  const values = known ? places.map(place => options[place].written) : wanted.map(value => PDFHexString.fromText(value))
  if (values.length) dict.set(PDFName.of('V'), values.length === 1 ? values[0] : dict.context.obj(values))
  else dict.delete(PDFName.of('V'))
  if (known && (places.length > 1 || places.some(place => options[place].shared))) dict.set(PDFName.of('I'), dict.context.obj(places))
  else dict.delete(PDFName.of('I'))
  field.doc.getForm().markFieldAsDirty(field.ref)
}

/** The field as pdf-lib's drawing should see it: with the texts of its entries instead of their values. */
export function shownChoice<T extends ChoiceField>(field: T): T {
  const options = choiceOptions(field).map(option => ({ ...option, label: drawableText(option.label) })), chosen = chosenValues(field, options)
  const labels = chosen.map(value => options.find(option => option.value === value)?.label ?? drawableText(value))
  const asked = new Map<string, number>()
  const selected = Object.assign(labels, {
    // The list drawing asks line by line whether a text is chosen; of two entries with the same text only the chosen one is.
    includes(text: string) {
      const nth = asked.get(text) ?? 0
      asked.set(text, nth + 1)
      const option = options.filter(({ label }) => label === text)[nth]
      return !!option && chosen.includes(option.value)
    },
  })
  return Object.create(field, { getSelected: { value: () => selected }, getOptions: { value: () => options.map(({ label }) => label) } }) as T
}
