/**
 * Redacted words in the hints of form fields the file keeps: a field's tooltip (/TU) and its name (/T, and /TM for exports). Nobody sees them on the
 * page, but they are in the file. Whether such a word is confidential only the person redacting knows, so both files are made:
 * one without these tooltips and with neutral names, which the cross-check has to pass, and one that differs from it in nothing else.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, type PDFObject } from 'pdf-lib'

export interface KeptHints {
  /** The redacted words found in hints; one that only occurs inside a longer one of them is left out. */
  words: string[]
  /** What these tooltips say, each wording once. */
  texts: string[]
  /** The names of fields that hold a word, each once. */
  names: string[]
  /** The neutral name in the other file and the one it stands for. */
  renamed: ReadonlyMap<string, string>
  /** How many fields carry such a hint, and the pages they are on (indices, ascending; a field without a place has none). */
  fields: number
  pageIndices: number[]
  /** The file with these hints; the other one, without them, is what the cross-check judged. */
  bytes: Uint8Array
}

const TU = PDFName.of('TU'), T = PDFName.of('T'), TM = PDFName.of('TM'), save = (doc: PDFDocument) => doc.save({ useObjectStreams: false, updateFieldAppearances: false })
const isWidget = (dict: PDFDict) => dict.lookup(PDFName.of('Subtype')) === PDFName.of('Widget')
const listOf = (dict: PDFDict, key: string) => { const list = dict.lookup(PDFName.of(key)); return list instanceof PDFArray ? list.asArray().map(item => dict.context.lookup(item)) : [] }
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

/** The boxes on the pages, everything above them, and the form's own tree. A comment's /T is its author: it is no field. */
function fieldDicts(doc: PDFDocument): Set<PDFDict> {
  const fields = new Set<PDFDict>()
  const down = (value: PDFObject | undefined) => {
    if (!(value instanceof PDFDict) || fields.has(value)) return
    fields.add(value)
    listOf(value, 'Kids').forEach(down)
    down(value.lookup(PDFName.of('Parent')))
  }
  const form = doc.catalog.lookup(PDFName.of('AcroForm'))
  if (form instanceof PDFDict) listOf(form, 'Fields').forEach(down)
  for (const page of doc.getPages()) for (const annot of listOf(page.node, 'Annots')) if (annot instanceof PDFDict && isWidget(annot)) down(annot)
  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFDict && (isWidget(object) || object.has(PDFName.of('FT')))) down(object)
  return fields
}

/** Short names no field has yet, none of which holds a redacted word. */
function* freeNames(taken: ReadonlySet<string>, words: readonly string[]): Generator<string, never> {
  for (let n = 1; ; n++) { const name = `F${n}`; if (!taken.has(name) && !words.some(word => lower(name).includes(lower(word)))) yield name }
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

/** `words`: the redacted words as the cross-check searches them (`deriveCanaries`). Undefined when no hint holds one. */
export async function withoutHints(bytes: Uint8Array, words: readonly string[]): Promise<{ bytes: Uint8Array; kept: KeptHints } | undefined> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), tips = new Map<PDFDict, string>(), names = new Map<PDFDict, string>(), mappings = new Map<PDFDict, string>()
  const all = fieldDicts(doc), taken = new Set<string>(), holds = (text: string) => words.some(word => lower(text).includes(lower(word)))
  for (const dict of all) {
    const text = textOf(dict.lookup(TU)), name = textOf(dict.lookup(T)), mapping = textOf(dict.lookup(TM))
    // Regardless of case: „FAMILIENKASSE“ gives the redacted „Familienkasse“ away as well.
    if (text !== undefined && holds(text)) tips.set(dict, text)
    if (name !== undefined) { taken.add(name); if (holds(name)) names.set(dict, name) }
    if (mapping !== undefined && holds(mapping)) mappings.set(dict, mapping)
  }
  const holders = new Set([...tips.keys(), ...names.keys(), ...mappings.keys()])
  if (!holders.size) return undefined
  const texts = [...new Set(tips.values())], held = [...new Set([...names.values(), ...mappings.values()])], searched = [...texts, ...held].map(lower)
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
  const fields = new Set([...holders].map(dict => { const parent = dict.lookup(PDFName.of('Parent')); return !dict.has(T) && parent instanceof PDFDict ? parent : dict }))
  const withTips = await save(doc), refs = new Set<PDFRef>()
  const free = freeNames(taken, words), renamed = new Map<string, string>(), given = new Map<PDFObject | undefined, Map<string, string>>()
  for (const [key, dicts] of [[TU, tips], [TM, mappings]] as const) for (const dict of dicts.keys()) { const own = dict.get(key); if (own instanceof PDFRef) refs.add(own); dict.delete(key) }
  for (const [dict, name] of names) {
    // Two entries of one name below the same parent are one field: they stay one.
    const parent = dict.lookup(PDFName.of('Parent')), siblings = given.get(parent) ?? new Map<string, string>(), next = siblings.get(name) ?? free.next().value
    given.set(parent, siblings.set(name, next)); renamed.set(next, name)
    const own = dict.get(T)
    if (own instanceof PDFRef) refs.add(own)
    dict.set(T, PDFString.of(next))
  }
  if (refs.size) { const used = stillUsed(doc, refs); for (const ref of refs) if (!used.has(ref)) doc.context.delete(ref) }
  return { bytes: await save(doc), kept: { words: named, texts, names: held, renamed, fields: fields.size, pageIndices, bytes: withTips } }
}
