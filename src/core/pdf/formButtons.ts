// Core module: check boxes and radio buttons of a PDF, read and written by the names their boxes carry (PDF 32000 12.7.4.2).
// One field may have several boxes with different values („ledig“, „verheiratet“); pdf-lib knows only the first box's.
import { PDFCheckBox, PDFDict, PDFHexString, PDFName, PDFRadioGroup, PDFString, type PDFField } from 'pdf-lib'
import { optionValue, type FieldOption } from '../forms'

export type ButtonField = PDFCheckBox | PDFRadioGroup
export const isButtonField = (field: PDFField): field is ButtonField => field instanceof PDFCheckBox || field instanceof PDFRadioGroup

const OFF = PDFName.of('Off')
interface ButtonState extends FieldOption { name: PDFName }
interface ButtonStates {
  /** Each value once; two boxes with the same name go on and off together. */
  states: ButtonState[]
  /** The state each box shows when it is on, in the order of the field's widgets. */
  ofWidget: ButtonState[]
}

/** The text of a name: UTF-8 as the specification asks for, otherwise the single bytes older programs wrote. */
function nameText(name: PDFName): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(name.asBytes()) } catch { return name.decodeText() }
}

export function buttonStates(field: ButtonField): ButtonStates {
  const widgets = field.acroField.getWidgets(), named = widgets.map(widget => widget.getOnValue())
  // A box without a drawing of its own names no state: it follows the first that does.
  const names = named.map(name => name ?? named.find(Boolean) ?? PDFName.of('Yes'))
  const texts = field.acroField.getExportValues()?.map(text => text.decodeText())
  // /Opt holds one text per box; any other number belongs to no box for certain.
  const opt = texts?.length === widgets.length ? texts : undefined
  const distinct = [...new Set(names)].map(name => ({ name, text: opt?.[names.indexOf(name)] }))
  const unique = distinct.every(({ text }) => text) && new Set(distinct.map(({ text }) => text)).size === distinct.length
  // `decodeText` maps every byte to one character, so different names never become the same value.
  const states = distinct.map(({ name, text }) => ({ name, value: unique ? text! : name.decodeText(), label: text || nameText(name) }))
  return { states, ofWidget: names.map(name => states.find(state => state.name === name)!) }
}

/** The state the file has on; undefined for none. */
export function selectedState(field: ButtonField, { states, ofWidget }: ButtonStates): ButtonState | undefined {
  const { acroField } = field, raw = acroField.getInheritableAttribute(PDFName.of('V')), value = raw && acroField.dict.context.lookup(raw)
  if (value instanceof PDFName) return states.find(state => state.name === value)
  if (value instanceof PDFString || value instanceof PDFHexString) {
    const text = value.decodeText()
    return states.find(state => state.value === text) ?? states.find(state => state.label === text)
  }
  // Without a value the boxes themselves say what is on.
  const on = acroField.getWidgets().findIndex((widget, index) => widget.getAppearanceState() === ofWidget[index].name)
  return on < 0 ? undefined : ofWidget[on]
}

/** Turns on the boxes with this value and all others off; '' turns every box off. */
export function writeButton(field: ButtonField, value: string) {
  const { states, ofWidget } = buttonStates(field), key = optionValue(states, value)
  const name = states.find(state => state.value === key)?.name ?? OFF
  field.acroField.dict.set(PDFName.of('V'), name)
  field.acroField.getWidgets().forEach((widget, index) => widget.setAppearanceState(ofWidget[index].name === name ? name : OFF))
  field.doc.getForm().markFieldAsDirty(field.ref)
}

/** Whether a box lacks the drawing of what it shows. „Off“ without one is no lack: the box is then empty. */
export const buttonNeedsDrawing = (field: ButtonField) => field.acroField.getWidgets().some(widget => {
  const normal = widget.getAppearances()?.normal, state = widget.getAppearanceState()
  return !(normal instanceof PDFDict) || (!!state && state !== OFF && !normal.has(state))
})
