/**
 * Redacted words in the tooltips (/TU) of form fields the file keeps. Nobody sees them on the page, but they are in the file.
 * Whether such a word is confidential only the person redacting knows, so both files are made: one without these tooltips,
 * which the unchanged cross-check has to pass, and one that differs from it in nothing but them.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib'

export interface KeptTooltips {
  /** The redacted words found in tooltips, without lines that only repeat another one of them. */
  words: string[]
  /** How many fields carry such a tooltip, and the pages they are on (indices, ascending; a field without a place has none). */
  fields: number
  pageIndices: number[]
  /** The file with these tooltips; the other one, without them, is what the cross-check judged. */
  bytes: Uint8Array
}

const TU = PDFName.of('TU'), save = (doc: PDFDocument) => doc.save({ useObjectStreams: false, updateFieldAppearances: false })
const isField = (dict: PDFDict) => dict.lookup(PDFName.of('Subtype')) === PDFName.of('Widget') || dict.has(PDFName.of('T')) || dict.has(PDFName.of('FT'))

/** `words`: the redacted words as the cross-check searches them (`deriveCanaries`). Undefined when no tooltip holds one. */
export async function withoutTooltips(bytes: Uint8Array, words: readonly string[]): Promise<{ bytes: Uint8Array; kept: KeptTooltips } | undefined> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), found = new Set<string>(), holders = new Set<PDFDict>()
  for (const [, dict] of doc.context.enumerateIndirectObjects()) {
    if (!(dict instanceof PDFDict) || !isField(dict)) continue
    const tip = dict.lookup(TU)
    if (!(tip instanceof PDFString) && !(tip instanceof PDFHexString)) continue
    let text: string
    // What cannot be read stays a finding of the cross-check.
    try { text = tip.decodeText() } catch { continue }
    const held = words.filter(word => text.includes(word))
    if (held.length) { holders.add(dict); held.forEach(word => found.add(word)) }
  }
  if (!holders.size) return undefined
  const pageIndices = doc.getPages().flatMap((page, index) => {
    const annots = page.node.lookup(PDFName.of('Annots'))
    return annots instanceof PDFArray && annots.asArray().some(ref => {
      let node = doc.context.lookup(ref)
      for (let depth = 0; node instanceof PDFDict && depth < 32; depth++) { if (holders.has(node)) return true; node = node.lookup(PDFName.of('Parent')) }
      return false
    }) ? [index] : []
  })
  const withTips = await save(doc)
  for (const dict of holders) dict.delete(TU)
  return { bytes: await save(doc), kept: { words: [...found].filter(word => ![...found].some(other => other !== word && word.includes(other))), fields: holders.size, pageIndices, bytes: withTips } }
}
