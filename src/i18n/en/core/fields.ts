import type { fieldsCore as De } from '../../de/core/fields'

export const fieldsCore: typeof De = {
  'fields.textName': 'Field',
  'fields.checkboxName': 'Checkbox',
  'fields.undo.add': 'Place form field',
  'fields.undo.acceptAll': 'Accept suggested form fields',
  'fields.undo.type': 'Fill in form field',
  'fields.undo.tick': 'Change checkbox',
  'fields.undo.rename': 'Name form field',
  'fields.refusal.signed': 'The PDF is signed: a new form field would invalidate the signature.',
  'fields.refusal.xfa': 'This is an XFA form: new form fields would not work in it.',
  'fields.refusal.checking': 'The PDF is still being checked for a signature. Form fields are available in a moment.',
  'fields.refusal.unknown': 'Whether the PDF is signed could not be checked, so new form fields stay locked.',
}
