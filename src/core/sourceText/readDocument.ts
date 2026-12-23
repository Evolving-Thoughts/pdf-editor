/** Reading a PDF for „Text ändern“: the bytes, their revision, and the refusals that hold for the whole document
 * (size, encryption, signatures, XFA, page count). */
import { carriesCertification } from '../pdf/permissions'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib'
import { msg } from '../../i18n'
import { fail } from './refusal'

const n = PDFName.of
async function hash(bytes: Uint8Array) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer),
    ),
    (v) => v.toString(16).padStart(2, '0'),
  ).join('')
}
export async function readDocument(input: Uint8Array, pageIndex: number) {
  if (!input.length || input.length > 16 * 1024 * 1024)
    fail(msg('sourceText.pdf.tooLarge'))
  const bytes = input.slice(),
    revision = await hash(bytes),
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  if (doc.isEncrypted || carriesCertification(doc))
    fail(
      msg('sourceText.pdf.encrypted'),
    )
  const form = doc.catalog.lookup(n('AcroForm'))
  if (form instanceof PDFDict) {
    // Ordinary form fields are widget annotations (protected obstacles below).
    // Signatures and XFA are refused: any content change would invalidate them.
    const flags = form.lookup(n('SigFlags'))
    if (form.has(n('XFA')) || (flags instanceof PDFNumber && flags.asNumber() & 1))
      fail(msg('sourceText.pdf.signedOrXfa'))
    const fields = form.lookup(n('Fields')),
      queue = fields instanceof PDFArray ? [...fields.asArray()] : []
    for (let guard = 0; queue.length; guard++) {
      // Every field must be checked: an unchecked rest could hide a signature.
      if (guard >= 20000 || queue.length > 20000) fail(msg('sourceText.pdf.formTooLarge'))
      const field = doc.context.lookup(queue.pop())
      if (!(field instanceof PDFDict)) continue
      if (field.lookup(n('FT'))?.toString() === '/Sig' && field.has(n('V')))
        fail(msg('sourceText.pdf.signed'))
      const kids = field.lookup(n('Kids'))
      if (kids instanceof PDFArray) for (const kid of kids.asArray()) queue.push(kid)
    }
  }
  const pages = doc.getPages(),
    page = pages[pageIndex]
  if (!page || pages.length > 2000)
    fail(
      msg('sourceText.pdf.noPage'),
    )
  return { doc, page, revision }
}
