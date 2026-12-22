// XFA beside ordinary fields. Most forms of public authorities carry both: the app fills the ordinary fields, but entered values
// would then contradict the XFA data. Left out of the working copy, the file is an ordinary form everywhere. Framework-free (ADR-004).
import { PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib'
import { carriesXfa } from './acroForm'
import { dropUnreachableObjects } from './optimizePdf'
import { dropUsageRights } from './permissions'
import { allFields, fieldKind, inspectStructures } from './preflight'

const key = PDFName.of

const PUSH_BUTTON = 1 << 16
/** Text, choice, tick box or option: not a button that starts something and no signature. */
function canFill(doc: PDFDocument, field: PDFDict): boolean {
  const kind = fieldKind(doc, field)
  if (kind !== '/Btn') return kind === '/Tx' || kind === '/Ch'
  let at: PDFDict | undefined = field
  for (let depth = 0; at && depth < 64; depth++) {
    const flags = at.lookup(key('Ff')), parent: unknown = at.lookup(key('Parent'))
    if (flags instanceof PDFNumber) return !(flags.asNumber() & PUSH_BUTTON)
    at = parent instanceof PDFDict ? parent : undefined
  }
  return true
}

/** Whether the file is an XFA form that also works without the XFA: it has ordinary fields on its pages, its pages are not
 *  drawn from the XFA alone, and no signature would break. A file that cannot be checked counts as no. */
export async function hasUsableFields(bytes: Uint8Array): Promise<boolean> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    if (!carriesXfa(doc)) return false
    const rendering = doc.catalog.lookup(key('NeedsRendering'))
    if (rendering instanceof PDFBool && rendering.asBoolean()) return false
    // Read from the dictionaries: asking pdf-lib for the form would already drop the XFA.
    const drawn = new Set(doc.getPages().flatMap(page => page.node.Annots()?.asArray().map(item => doc.context.lookup(item)) ?? []))
    const fillable = allFields(doc, doc.catalog.lookupMaybe(key('AcroForm'), PDFDict)).some(field => drawn.has(field) && canFill(doc, field))
    return fillable && (await inspectStructures(bytes)).find(finding => finding.kind === 'signature')?.state === 'none'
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
