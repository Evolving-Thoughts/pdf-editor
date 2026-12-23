import type * as De from '../de/shell'

export const meta: typeof De.meta = {
  title: 'PDF Editor',
  description: 'Fill in, sign, comment on, redact and edit the text of PDFs in your browser. The file never leaves your device.',
}

export const language: typeof De.language = {
  label: 'Language',
  de: 'Deutsch',
  en: 'English',
  changed: 'Language: English',
}

export const common: typeof De.common = {
  cancel: 'Cancel',
  close: 'Close',
  moreAbout: 'More about this',
  pages: count => `${count} ${count === 1 ? 'page' : 'pages'}`,
  edits: count => (count === 1 ? '1 edit' : `${count} edits`),
  fallbackName: 'Document',
}

export const start: typeof De.start = {
  title: 'Your PDF never leaves this device.',
  openRegion: 'Open a PDF and recent PDFs',
  dropRelease: 'Release to open',
  dropHere: 'Drag a PDF here',
  or: 'or',
  open: 'Open PDF',
  scan: 'Scan with the camera',
  opening: 'Opening PDF …',
  loading: 'The editor is still loading, just a moment …',
  cancelOpening: 'Cancel opening',
  recent: 'Recent PDFs',
  noDrafts: 'Nothing edited yet. As soon as you edit a PDF, it shows up here with its changes, saved automatically and encrypted in this browser.',
  draftOpening: ' · opening …',
  draftGo: 'Continue',
  deleteDraft: 'Remove from Recent PDFs',
  deleteDraftNamed: name => `Remove “${name}” from Recent PDFs`,
  draftsHere: 'This list stays in this browser only, encrypted.',
  draftsMore: 'The name, pages and content of each PDF are stored encrypted in the vault (AES-GCM). Your passkey or password gives the key; without it nobody can open them, not even someone using this device account.',
  lede: 'You edit on a foil over the original. When you export, it becomes a real PDF with your changes.',
  stepOriginal: 'Original',
  stepOriginalNote: 'stays unchanged',
  stepFoil: 'Foil with your changes',
  stepFoilNote: 'can be undone at any time',
  stepFinal: 'Finished PDF',
  stepFinalNote: 'changes written in for good',
  uspTitle: 'Really change existing text – not just cover it up.',
  uspNote: 'Where that is not safe, for example in signed PDFs or on pages redacted as an image, we tell you why.',
  demoLabel: 'Example: “The rent is 850 euros” becomes “The rent is 870 euros”.',
  demoBefore: 'The rent is ',
  demoOld: '850',
  demoNew: '870',
  demoAfter: ' euros.',
}

export const drafts: typeof De.drafts = {
  today: time => `today, ${time}`,
  yesterday: time => `yesterday, ${time}`,
  menu: 'Recent PDFs',
  menuEmpty: 'Recent PDFs · none',
  none: 'No PDFs edited yet.',
  unreadable: n => n === 1 ? 'One entry cannot be opened. It stays saved.' : `${n} entries cannot be opened. They stay saved.`,
  changes: count => (count === 1 ? '1 change' : `${count} changes`),
  active: 'Active',
  opening: 'Opening…',
  openNew: 'Open a new PDF…',
}

export const crash: typeof De.crash = {
  title: 'The display has stopped',
  again: 'The display has stopped again',
  lede: 'Something went wrong in the app. Your PDF file itself is unchanged.',
  standing: {
    none: 'No PDF was open.',
    unchanged: 'There was nothing to save in your PDF.',
    saved: 'Your changes are saved, only on this device. After “Reload” the PDF is under “Recent PDFs”.',
    saving: 'Your changes are still here and are being saved …',
    kept: 'Your changes are still here, but not saved. “Show again” lets you go on with them, “Reload” discards them.',
  },
  lostField: 'The text still in the field in “Edit text” is lost.',
  lostScan: 'The scanned pages not yet added are lost.',
  lastStep: 'The last step may be the cause. You can take it back; “Redo” brings it back.',
  show: 'Show again',
  showWithoutLast: 'Show without the last step',
  reload: 'Reload',
  note: 'Open tools and windows are closed afterwards. Nothing about the error is sent anywhere.',
}
