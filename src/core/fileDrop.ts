// Files dropped on the app (framework-free, ADR-004): one PDF opens, pictures dropped on a page belong to the page.

export type FileDrop<F> =
  /** Not the app's: no files, or pictures for the page under them (it imports them itself). */
  | { kind: 'pass' }
  /** Taken and dropped: the export dialog is open, or the document is busy. */
  | { kind: 'held' }
  /** Taken, but not one PDF: said so. */
  | { kind: 'refused' }
  | { kind: 'open'; file: F }

const isPdf = (file: { type: string; name: string }) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
const isPicture = (file: { type: string }) => /^image\/(png|jpeg)$/.test(file.type)

/** `onPage`: dropped on a page; `busy`: the document cannot take another now (working, pages building, a crop open). */
export function fileDrop<F extends { type: string; name: string }>(files: readonly F[], at: { exportOpen: boolean; onPage: boolean; busy: boolean }): FileDrop<F> {
  if (!files.length) return { kind: 'pass' }
  if (at.exportOpen) return { kind: 'held' }
  const pdfs = files.filter(isPdf)
  if (!pdfs.length && at.onPage && files.every(isPicture)) return { kind: 'pass' }
  if (at.busy) return { kind: 'held' }
  if (files.length !== 1 || pdfs.length !== 1) return { kind: 'refused' }
  return { kind: 'open', file: pdfs[0] }
}
