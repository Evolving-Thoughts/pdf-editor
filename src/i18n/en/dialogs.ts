import type * as De from '../de/dialogs'

export const confirm: typeof De.confirm = {
  deleteDraftTitle: 'Remove from Recent PDFs?',
  deleteDraftSubject: (name, details) => `“${name}” · ${details}`,
  deleteDraftMessage: closes => `${closes ? 'The saved state is deleted from this browser with all changes, and the document is closed.' : 'The saved state is deleted from this browser with all changes.'} This cannot be undone. Your PDF file itself stays untouched.`,
  deleteDraftConfirm: 'Remove',
  draftFallbackName: 'PDF',
}
