import type { Command } from './commands'
import type { EditorState } from './model'
import { MessageError, msg } from '../i18n'
export type NativeFieldValue = string | boolean | string[]
export type FormValues = Record<string, NativeFieldValue>
/** One value a field offers: what is stored and written, and what the person reads. */
export interface FieldOption { value: string; label: string }
export interface NativeWidget {
  id: string
  key: string
  name: string
  label: string
  kind: 'text' | 'checkbox' | 'radio' | 'choice'
  value: NativeFieldValue
  pageIndex: number
  x: number; y: number; width: number; height: number
  inputWidth: number; inputHeight: number; rotation: number
  readOnly: boolean
  multiline?: boolean; password?: boolean; maxLength?: number
  /** Choices, radio buttons, and check boxes that share a name but not a value; `option`: the value this box stands for. */
  options?: FieldOption[]; option?: string; editable?: boolean; multiple?: boolean
  autoFont?: boolean; unit?: number; borderWidth?: number; combed?: boolean
  fontSize: number; alignment: 'left' | 'center' | 'right'
}
export const formKey = (source: string, name: string) => JSON.stringify([source, name])
/** The value of the option a text names; drafts from before may hold what was shown instead. Other text stays. */
export const optionValue = (options: readonly FieldOption[], text: string) =>
  (options.find(option => option.value === text) ?? options.find(option => option.label === text))?.value ?? text

type StoredField = Pick<NativeWidget, 'kind' | 'options'>
/**
 * What an entered value means for this field; undefined leaves the field as the file has it.
 * Check boxes that share a name were once stored as one true or false: false still empties them all, but true does not say
 * which box was meant, so it counts as no entry rather than ticking a wrong one.
 */
export function enteredFieldValue(field: StoredField, value: NativeFieldValue | undefined): NativeFieldValue | undefined {
  const options = field.options
  if (value === undefined || !options) return value
  if (typeof value === 'boolean') return field.kind !== 'checkbox' ? value : value ? undefined : ''
  return Array.isArray(value) ? value.map(text => optionValue(options, text)) : optionValue(options, value)
}
/** What the field shows: the entry, or else the file's own value. */
export const shownFieldValue = (field: StoredField & Pick<NativeWidget, 'value'>, value: NativeFieldValue | undefined) =>
  enteredFieldValue(field, value) ?? field.value

export function validateFieldValue(field: Pick<NativeWidget, 'kind' | 'readOnly' | 'maxLength' | 'options' | 'editable' | 'multiple'>, value: NativeFieldValue) {
  if (field.readOnly) throw new MessageError(msg('pages.fieldReadOnly'))
  const offered = (text: string) => !!field.options?.some(option => option.value === text)
  if (field.kind === 'checkbox') {
    if (field.options ? typeof value !== 'string' || (value !== '' && !offered(value)) : typeof value !== 'boolean') throw new MessageError(msg('pages.badCheckbox'))
  } else if (field.kind === 'text') {
    if (typeof value !== 'string' || (field.maxLength !== undefined && value.length > field.maxLength)) throw new MessageError(msg('pages.fieldTooLong'))
  } else {
    const selected = typeof value === 'string' ? value ? [value] : [] : Array.isArray(value) ? value : null
    if (!selected || (!field.multiple && selected.length > 1) || (!field.editable && selected.some(v => !offered(v)))) throw new MessageError(msg('pages.badChoice'))
  }
}
interface FieldCommand extends Command { edit: { key: string; session?: string; before: FormValues | undefined } }
export function setNativeFieldValue(state: EditorState, field: NativeWidget, value: NativeFieldValue, session?: string): Command {
  validateFieldValue(field, value)
  const before = state.formValues ? structuredClone(state.formValues) : undefined
  const after = { ...before, [field.key]: structuredClone(value) }
  const build = (first: FormValues | undefined): FieldCommand => ({
    label: msg('objects.undo.formField'), edit: { key: field.key, session, before: first },
    apply: s => { s.formValues = structuredClone(after) },
    revert: s => { s.formValues = first ? structuredClone(first) : undefined },
    merge: previous => {
      const old = previous as Partial<FieldCommand>
      return (field.kind === 'text' || field.editable) && session && old.edit?.key === field.key && old.edit.session === session ? build(old.edit.before) : null
    },
  })
  return build(before)
}
