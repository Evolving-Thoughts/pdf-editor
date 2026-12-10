// The page manager's flows outside its view (T36): the words for an outcome of PagesSession and the workers it uses, shared by
// the manager and by a PDF pasted into the document.
import { extractInWorker, preflightInWorker } from '../core/pdf/exportJob'
import { loadPdf, type PdfHandle } from '../core/pdf/loadPdf'
import { normalizeA4 } from '../core/pdf/normalizeA4'
import { importPageFile, preparePages, textPageBytes } from '../core/pdf/pageOperations'
import type { PagesOutcome, PagesPorts } from '../core/pagesSession'
import { say, t } from '../i18n'

/** What the manager says about an outcome of the session, and whether it is a problem. Empty: nothing to say. */
export function saidOf(outcome: PagesOutcome): { text: string; problem: boolean } {
  const m = t.pages.manager
  switch (outcome.kind) {
    case 'failed': return { problem: true, text: { a4: m.a4Failed, insert: m.insertFailed, extract: m.extractFailed, crop: m.failed, delete: m.failed }[outcome.what] }
    case 'changed': return { problem: true, text: { a4: m.changedReopen, insert: m.pagesChanged, extract: m.changedChoose, crop: m.changedChoose, delete: m.changedChoose }[outcome.what] }
    case 'rejected': return { problem: true, text: say(outcome.reason) }
    case 'ready': return { problem: false, text: outcome.what === 'a4' ? m.a4Preview : m.cropEditing }
    case 'cancelled': return { problem: false, text: { crop: outcome.byKey ? m.cropCancelledKept : m.cropCancelled, a4: m.a4Cancelled, delete: m.deleteCancelled, extract: m.extractCancelled, insert: '' }[outcome.what] }
    case 'done': return { problem: false, text: { crop: m.cropDone, a4: m.a4Done, delete: m.deleted(outcome.count), extract: m.extracted(outcome.count), insert: m.inserted(outcome.count) }[outcome.what] }
  }
}

/** The page manager's workers and files (T33.5); `originalBytes` is read when a change is written, for the document open then. */
export const pagesPorts = (originalBytes: () => number): PagesPorts<PdfHandle> => ({
  normalizeA4: snapshot => normalizeA4(snapshot),
  loadPreview: bytes => loadPdf(t.pages.manager.a4PreviewName, bytes),
  preflight: snapshot => preflightInWorker(snapshot),
  extract: (snapshot, ids) => extractInWorker(snapshot, ids),
  importPages: async (from, size) => {
    if (from.kind === 'text') return preparePages(await textPageBytes(from.text, size), t.pages.manager.textPageName)
    return importPageFile(from.file, size)
  },
  get originalBytes() { return originalBytes() },
})
