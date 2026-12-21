// The source PDFs of the pages, read by pdf-lib once per file and shared: the field search and Enter on a drawn line both read
// their drawn lines from them. A file is its bytes; new bytes (an inserted file, a new original) are read anew.
import { PDFDocument } from 'pdf-lib'
import type { DocumentPage, PageSource } from '../core/pages'

const read = new WeakMap<ArrayBuffer, Promise<PDFDocument>>()

/** The bytes a page comes from: the original or one of the files inserted into it. */
export const pageSourceBytes = (page: DocumentPage, original: ArrayBuffer | null | undefined, sources: readonly PageSource[] | undefined) =>
  page.sourceId === 'original' ? original ?? undefined : sources?.find(source => source.id === page.sourceId)?.bytes

export function sourceDocument(bytes: ArrayBuffer): Promise<PDFDocument> {
  let source = read.get(bytes)
  if (!source) {
    read.set(bytes, (source = PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })))
    source.catch(() => { if (read.get(bytes) === source) read.delete(bytes) })
  }
  return source
}
