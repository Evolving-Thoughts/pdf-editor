import type * as De from '../de/dialogs'

export const confirm: typeof De.confirm = {
  deleteDraftTitle: 'Delete draft?',
  deleteDraftSubject: (name, details) => `“${name}” · ${details}`,
  deleteDraftMessage: closes => `${closes ? 'The draft is deleted from this device with all changes, and the document is closed.' : 'The draft is deleted from this device with all changes.'} This cannot be undone. Your PDF file itself stays untouched.`,
  deleteDraftConfirm: 'Delete draft',
  draftFallbackName: 'Draft',
}
