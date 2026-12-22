// XFA beside ordinary fields. Most forms of public authorities carry both: the app fills the ordinary fields, but entered values
// would then contradict the XFA data. Left out of the working copy, the file is an ordinary form everywhere. Framework-free (ADR-004).
import { PDFBool, PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { carriesXfa } from './acroForm'
import { dropUnreachableObjects } from './optimizePdf'
import { dropUsageRights } from './permissions'
import { inspectStructures } from './preflight'

const key = PDFName.of

/** Whether the file is an XFA form that also works without the XFA: it has ordinary fields on its pages, its pages are not
 *  drawn from the XFA alone, and no signature would break. A file that cannot be checked counts as no. */
export async function hasUsableFields(bytes: Uint8Array): Promise<boolean> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    if (!carriesXfa(doc)) return false
    const rendering = doc.catalog.lookup(key('NeedsRendering'))
    if (rendering instanceof PDFBool && rendering.asBoolean()) return false
    // Read from the pages: asking pdf-lib for the form would already drop the XFA.
    const widgets = doc.getPages().some(page => page.node.Annots()?.asArray().some(item => {
      const annotation = doc.context.lookup(item)
      return annotation instanceof PDFDict && annotation.lookup(key('Subtype')) === key('Widget')
    }))
    return widgets && (await inspectStructures(bytes)).find(finding => finding.kind === 'signature')?.state === 'none'
  } catch { return false }
}

/** The same file as an ordinary form; the XFA with its data is no longer in it. The input stays as it is. */
export async function withoutXfa(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  doc.catalog.lookupMaybe(key('AcroForm'), PDFDict)?.delete(key('XFA'))
  dropUsageRights(doc)
  dropUnreachableObjects(doc)
  return doc.save({ updateFieldAppearances: false, addDefaultPage: false })
}
