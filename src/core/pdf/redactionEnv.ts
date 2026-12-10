// The redaction env of the app: worker steps in the export worker, page text and
// page images from pdf.js on the composed file (same calls as for the open document).
import { composeRedactionInWorker, finishRedactionInWorker, type JobOptions } from './exportJob'
import { loadPdf } from './loadPdf'
import { textOf } from '../textCache'
import type { RedactionEnv } from './redactDocument'

export const browserRedactionEnv = (options: Pick<JobOptions, 'signal'> = {}): RedactionEnv => ({
  compose: snapshot => composeRedactionInWorker(snapshot, options),
  finish: input => finishRedactionInWorker(input, options),
  async open(bytes) {
    const handle = await loadPdf('redaction', bytes)
    return {
      text: index => textOf(handle).text(index).then(text => text.fragments),
      size: index => handle.getPageSize(index + 1),
      rasterize: (index, marks) => handle.rasterizePage(index + 1, marks),
      suggest: (index, marks) => handle.suggestReplacements(index + 1, marks),
      destroy: () => handle.destroy(),
    }
  },
})
