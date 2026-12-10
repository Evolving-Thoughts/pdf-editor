import type { locks as De } from '../../de/core/locks'

export const locks: typeof De = {
  'lock.pageBusy': 'The pages are being updated. Available again in a moment.',
  'lock.pagesFailed': 'The pages could not be updated. Try again or undo the last change.',
  'lock.lifted': 'The foil is lifted. Put it back to edit (Esc).',
  'lock.crop': 'Apply or cancel the crop first.',
  'lock.a4': 'Apply or cancel the change to A4 first.',
  'lock.delete': 'Confirm or cancel the deletion first.',
  'lock.extract': 'Finish or cancel saving the chosen pages first.',
  'lock.insert': 'Pages are being inserted. Available again in a moment.',
  'lock.redactionBeforeExport': 'To export, apply or discard the redaction first.',
  'lock.redactionPending': 'Apply or discard the pending redaction first.',
  'lock.pagesOpen': 'Close page management first.',
  'lock.noPages': 'The document has no pages.',
}
