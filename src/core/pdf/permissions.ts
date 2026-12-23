// The catalog's /Perms (PDF 32000 12.8.4). A certified file is signed. Usage rights (/UR3) are no signature of the content: with
// them Adobe lets its free reader save a form, and nearly every form of a public authority carries them.
import { PDFDict, PDFName, type PDFDocument } from 'pdf-lib'

const key = PDFName.of
const USAGE_RIGHTS = ['UR', 'UR3'].map(key)
const permissions = (doc: PDFDocument): PDFDict | undefined => {
  const value = doc.catalog.lookup(key('Perms'))
  return value instanceof PDFDict ? value : undefined
}

/** Permissions that hold a signature. One this app does not know counts as such. */
export function carriesCertification(doc: PDFDocument): boolean {
  const entries = permissions(doc)?.keys()
  return !!entries && !(entries.length && entries.every(entry => USAGE_RIGHTS.includes(entry)))
}

/** Usage rights hold only for the untouched file: in a changed one Adobe refuses to fill and save the form because of them. */
export function dropUsageRights(doc: PDFDocument): void {
  const entries = permissions(doc)
  if (!entries) return
  for (const right of USAGE_RIGHTS) entries.delete(right)
  if (!entries.keys().length) doc.catalog.delete(key('Perms'))
}
