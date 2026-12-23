import type * as De from '../de/dialogs'

export const confirm: typeof De.confirm = {
  deleteDraftTitle: 'Remove from Recent PDFs?',
  deleteDraftSubject: (name, details) => `“${name}” · ${details}`,
  deleteDraftMessage: closes => `${closes ? 'The saved state is deleted from this browser with all changes, and the document is closed.' : 'The saved state is deleted from this browser with all changes.'} This cannot be undone. Your PDF file itself stays untouched.`,
  deleteDraftConfirm: 'Remove',
  draftFallbackName: 'PDF',
  xfaTitle: 'Fill in the form?',
  xfaMessage: 'This form also contains an XFA form, an older technology. So that you can fill in the fields, redact and change pages, the app leaves it out of its working copy. Automatic calculations in it are lost. Your file stays unchanged.',
  xfaConfirm: 'Fill in fields',
  xfaCancel: 'Open unchanged',
  takeOverTitle: 'Open in another tab',
  takeOverSubject: name => `“${name}”`,
  takeOverMessage: 'This PDF is open in another tab of this browser. A PDF is only ever edited in one tab, so no two versions arise. Taking it over makes the other tab save it and close it.',
  takeOverConfirm: 'Take over here',
  forceTitle: 'The other tab does not answer',
  forceMessage: 'It may be stuck or paused by the browser. If you take over anyway, the last saved state opens here. If the other tab had unsaved changes, it saves them once it runs again; both versions are then in Recent PDFs, nothing is lost.',
  forceConfirm: 'Take over anyway',
}
