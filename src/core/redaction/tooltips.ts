/**
 * Redacted words in the tooltips (/TU) of form fields the file keeps. Nobody sees them on the page, but they are in the file.
 * Whether such a word is confidential only the person redacting knows, so both files are made: one without these tooltips,
 * which the unchanged cross-check has to pass, and one that differs from it in nothing but them.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, type PDFObject } from 'pdf-lib'

export interface KeptTooltips {
  /** The redacted words found in tooltips; one that only occurs inside a longer one of them is left out. */
  words: string[]
  /** What these tooltips say, each wording once. */
  texts: string[]
  /** How many fields carry such a tooltip, and the pages they are on (indices, ascending; a field without a place has none). */
  fields: number
  pageIndices: number[]
  /** The file with these tooltips; the other one, without them, is what the cross-check judged. */
  bytes: Uint8Array
}

const TU = PDFName.of('TU'), save = (doc: PDFDocument) => doc.save({ useObjectStreams: false, updateFieldAppearances: false })
const isWidget = (dict: PDFDict) => dict.lookup(PDFName.of('Subtype')) === PDFName.of('Widget')
const isField = (dict: PDFDict) => isWidget(dict) || dict.has(PDFName.of('T')) || dict.has(PDFName.of('FT'))
const lower = (text: string) => text.toLocaleLowerCase('de')

/** Undefined for what cannot be read: it stays a finding of the cross-check. */
function textOf(value: PDFObject | undefined): string | undefined {
  if (!(value instanceof PDFString) && !(value instanceof PDFHexString)) return undefined
  try {
    const bytes = value.asBytes()
    // PDF 2.0 also allows UTF-8 behind its mark, which pdf-lib reads as single bytes.
    return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : value.decodeText()
  } catch { return undefined }
}

/** Fields may also stand directly in a page's /Annots instead of as objects of their own. */
function fieldDicts(doc: PDFDocument): Set<PDFDict> {
  const annotations = doc.getPages().flatMap(page => { const annots = page.node.lookup(PDFName.of('Annots')); return annots instanceof PDFArray ? annots.asArray().map(item => doc.context.lookup(item)) : [] })
  const objects = [...doc.context.enumerateIndirectObjects().map(([, object]) => object), ...annotations]
  return new Set(objects.filter((object): object is PDFDict => object instanceof PDFDict && isField(object)))
}

/** The references among `wanted` that some object of the file still uses. */
function stillUsed(doc: PDFDocument, wanted: ReadonlySet<PDFRef>): Set<PDFRef> {
  const used = new Set<PDFRef>()
  const visit = (value: PDFObject | undefined) => {
    if (value instanceof PDFRef) { if (wanted.has(value)) used.add(value) }
    else if (value instanceof PDFArray) value.asArray().forEach(visit)
    else if (value instanceof PDFDict) value.values().forEach(visit)
    else if (value instanceof PDFRawStream) visit(value.dict)
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) visit(object)
  return used
}

/** Whether `word` stands anywhere in `text` other than inside one of the longer words. */
function onItsOwn(word: string, text: string, longer: readonly string[]): boolean {
  let rest = text
  for (const other of longer) rest = rest.split(other).join('\0')
  return rest.includes(word)
}

/** `words`: the redacted words as the cross-check searches them (`deriveCanaries`). Undefined when no tooltip holds one. */
export async function withoutTooltips(bytes: Uint8Array, words: readonly string[]): Promise<{ bytes: Uint8Array; kept: KeptTooltips } | undefined> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), holders = new Map<PDFDict, string>()
  for (const dict of fieldDicts(doc)) {
    const text = textOf(dict.lookup(TU))
    // Regardless of case: „FAMILIENKASSE“ gives the redacted „Familienkasse“ away as well.
    if (text !== undefined && words.some(word => lower(text).includes(lower(word)))) holders.set(dict, text)
  }
  if (!holders.size) return undefined
  const texts = [...new Set(holders.values())], searched = texts.map(lower)
  const byLength = words.filter(word => searched.some(text => text.includes(lower(word)))).sort((a, b) => b.length - a.length)
  const named = byLength.filter((word, index) => searched.some(text => onItsOwn(lower(word), text, byLength.slice(0, index).map(lower))))
  const pageIndices = doc.getPages().flatMap((page, index) => {
    const annots = page.node.lookup(PDFName.of('Annots'))
    return annots instanceof PDFArray && annots.asArray().some(item => {
      let node = doc.context.lookup(item)
      for (let depth = 0; node instanceof PDFDict && depth < 32; depth++) { if (holders.has(node)) return true; node = node.lookup(PDFName.of('Parent')) }
      return false
    }) ? [index] : []
  })
  // The boxes of one field (no name of their own) count as that field.
  const fields = new Set([...holders.keys()].map(dict => { const parent = dict.lookup(PDFName.of('Parent')); return !dict.has(PDFName.of('T')) && parent instanceof PDFDict ? parent : dict }))
  const withTips = await save(doc), refs = new Set<PDFRef>()
  for (const dict of holders.keys()) { const own = dict.get(TU); if (own instanceof PDFRef) refs.add(own); dict.delete(TU) }
  if (refs.size) { const used = stillUsed(doc, refs); for (const ref of refs) if (!used.has(ref)) doc.context.delete(ref) }
  return { bytes: await save(doc), kept: { words: named, texts, fields: fields.size, pageIndices, bytes: withTips } }
}
