/** Canary check: text read under the areas before removal must not occur in any decompressed object of the output. */
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFDocument, type PDFObject } from 'pdf-lib'
import { nameOf } from './fonts'
import type { StreamText } from './paint'
import { isCollection, isContentName, isGlyphName, isPdfName, isTypeface, withoutCMapFrame, withoutFormatWords } from './pdfVocabulary'
import { decodeStream, latin1, VerifyError } from './streams'
import type { VerifyCanaries, VerifyFinding } from './types'

/** At least three characters; number groups also without their spaces ("DE89 3704" → "DE893704"). */
export function deriveCanaries(texts: readonly string[]): string[] {
  const out: string[] = []
  const add = (value: string) => { if ([...value].length >= 3 && !out.includes(value)) out.push(value) }
  for (const raw of texts) {
    const text = raw.replace(/\s+/g, ' ').trim()
    add(text)
    if (/\d/.test(text) && /\s/.test(text)) add(text.replace(/\s+/g, ''))
  }
  return out
}
/** A resource name pdf-lib makes up: a tag, a dash and up to ten random digits (`Helvetica-7098480789`, `Image-42`). */
const GENERATED = /^[A-Za-z][\w.+]*(?:-[A-Za-z][\w.+]*)*-\d{1,10}$/
const isGeneratedName = (name: string) => GENERATED.test(name)
/** Such names in content: they carry nothing of the file's text, but short canaries match their digits by chance. */
const withoutGeneratedNames = (text: string) => text.replace(/\/([^\s\0/[\]<>(){}%]+)/g, (all, name: string) => isGeneratedName(name.replace(/#([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))) ? '/' : all)
const bytesToString = (bytes: Iterable<number>) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return s }
const utf16 = (text: string) => bytesToString([...text].flatMap(c => { const units: number[] = []; for (let i = 0; i < c.length; i++) units.push(c.charCodeAt(i) >> 8, c.charCodeAt(i) & 255); return units }))
const utf8 = (text: string) => bytesToString(new TextEncoder().encode(text))
/** Binary programs and sample data: their bytes are not text, a short canary would match by chance. Their dictionaries are still searched. */
function binary(stream: PDFRawStream, fontFiles: Set<PDFRawStream>) {
  const subtype = nameOf(stream.dict.lookup(PDFName.of('Subtype'))), type = nameOf(stream.dict.lookup(PDFName.of('Type')))
  return fontFiles.has(stream) || subtype === 'Image' || type === 'XObject' && subtype === 'Image' || stream.dict.has(PDFName.of('N')) && !stream.dict.has(PDFName.of('Subtype')) && !stream.dict.has(PDFName.of('Type'))
}
/** A name of an object: structure (a dictionary key, or a name under a structural key such as /Type), a real form field's name
 *  (/T), or a value (/V /Positiv, /AS, a name under any other key). A value is what the file says: a redacted one is found. */
interface Name { raw?: string; text: string; kind: 'key' | 'field' | 'value' }
/** A name of the PDF language itself; a glyph's name counts only where a font lists glyphs, a typeface's only where a font is named. */
const ofFormat = (text: string, key: string) => isPdfName(text) || (key === 'Differences' && isGlyphName(text)) || ((key === 'BaseFont' || key === 'FontName') && isTypeface(text))
/** The strings in which a font names a character collection or its typeface. */
const formatString = (dict: PDFDict, key: string, text: string) =>
  (key === 'Registry' || key === 'Ordering') && dict.has(PDFName.of('Supplement')) && isCollection(text) ||
  key === 'FontFamily' && nameOf(dict.lookup(PDFName.of('Type'))) === 'FontDescriptor' && isTypeface(text)
/** What one object holds: byte strings, Unicode text, and names with their bytes. */
interface Found { raw: string[]; text: string[]; names: Name[] }
/** What the parsed file says about its dictionaries: the form fields of its AcroForm tree (a comment's /T is its author, a
 *  page tree's or a name tree's /Kids makes no field) and the appearance-state dictionaries, whose keys are field values. */
interface Scope { fields: Set<PDFDict>; states: Set<PDFDict>; content: Set<PDFRawStream>; cmaps: Set<PDFRawStream>; glyphs: Set<PDFDict>; structural: boolean }
const emptyScope = (structural: boolean): Scope => ({ fields: new Set(), states: new Set(), content: new Set(), cmaps: new Set(), glyphs: new Set(), structural })
function scopeOf(doc: PDFDocument): Scope {
  const scope = emptyScope(true), context = doc.context
  const field = (value: PDFObject | undefined, depth = 0) => {
    const dict = value === undefined ? undefined : context.lookup(value)
    if (!(dict instanceof PDFDict) || scope.fields.has(dict) || depth > 32) return
    scope.fields.add(dict)
    const kids = dict.lookup(PDFName.of('Kids'))
    if (kids instanceof PDFArray) for (const kid of kids.asArray()) field(kid, depth + 1)
  }
  const form = doc.catalog.lookup(PDFName.of('AcroForm'))
  const fields = form instanceof PDFDict ? form.lookup(PDFName.of('Fields')) : undefined
  if (fields instanceof PDFArray) for (const item of fields.asArray()) field(item)
  const stream = (value: PDFObject | undefined, to = scope.content) => { const found = value === undefined ? undefined : context.lookup(value); if (found instanceof PDFRawStream) to.add(found) }
  const visit = (value: PDFObject | undefined, depth = 0) => {
    if (value === undefined || depth > 32) return
    if (value instanceof PDFArray) { for (const item of value.asArray()) visit(item, depth + 1); return }
    if (!(value instanceof PDFDict)) return
    const appearance = value.lookup(PDFName.of('AP'))
    if (appearance instanceof PDFDict) for (const key of ['N', 'D', 'R']) { const states = appearance.lookup(PDFName.of(key)); if (states instanceof PDFDict) scope.states.add(states) }
    const type = nameOf(value.lookup(PDFName.of('Type')))
    if (type === 'Page') {
      const contents = value.lookup(PDFName.of('Contents'))
      if (contents instanceof PDFArray) contents.asArray().forEach(item => stream(item)); else stream(value.get(PDFName.of('Contents')))
    }
    if (type === 'Font') stream(value.get(PDFName.of('ToUnicode')), scope.cmaps)
    if (type === 'Font' && nameOf(value.lookup(PDFName.of('Subtype'))) === 'Type3') {
      const procs = value.lookup(PDFName.of('CharProcs'))
      if (procs instanceof PDFDict) { scope.glyphs.add(procs); for (const [, proc] of procs.entries()) stream(proc) }
    }
    for (const [, item] of value.entries()) visit(item, depth + 1)
  }
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream) {
      // Page content, form XObjects (appearances too), tiling patterns: their names are resource names and tags.
      if (nameOf(object.dict.lookup(PDFName.of('Subtype'))) === 'Form' || object.dict.has(PDFName.of('PatternType'))) scope.content.add(object)
      visit(object.dict)
    } else visit(object)
  }
  return scope
}
/** Keys whose name values come from the format's own vocabulary (/Type /Page, /Subtype /Text, /BaseFont /Helvetica,
 *  /Filter, /S /GoTo): structure like a key. Every other key, known to carry content (/V, /AS, /Opt, /D) or unknown, makes
 *  its name values values, which are searched. */
const STRUCTURE_VALUES = new Set(['FontStretch', 'Type', 'Subtype', 'S', 'FT', 'Filter', 'ColorSpace', 'CS', 'Alternate', 'BaseFont', 'FontName',
  'Encoding', 'BaseEncoding', 'CIDToGIDMap', 'BM', 'Intent', 'SMask', 'TR', 'TR2', 'BG', 'BG2', 'UCR', 'UCR2', 'Trapped',
  'PageLayout', 'PageMode', 'NonFullScreenPageMode', 'Direction', 'PrintScaling', 'Duplex', 'Tabs', 'Version', 'CFM', 'SubFilter'])
function walk(value: PDFObject | undefined, scope: Scope, found: Found, depth = 0, parentKey = '') {
  if (depth > 32 || value === undefined) return
  if (value instanceof PDFString || value instanceof PDFHexString) { found.raw.push(bytesToString(value.asBytes())); try { found.text.push(value.decodeText()) } catch { /* raw bytes are searched */ } }
  else if (value instanceof PDFName) { if (!isGeneratedName(value.decodeText()) && !(scope.structural && (STRUCTURE_VALUES.has(parentKey) || parentKey === 'Differences') && ofFormat(value.decodeText(), parentKey))) found.names.push({ text: value.decodeText(), kind: STRUCTURE_VALUES.has(parentKey) ? 'key' : 'value' }) }
  else if (value instanceof PDFArray) for (const item of value.asArray()) walk(item, scope, found, depth + 1, parentKey)
  else if (value instanceof PDFDict) {
    const field = scope.fields.has(value), states = scope.states.has(value)
    for (const [key, item] of value.entries()) {
      if (!isGeneratedName(key.decodeText()) && !(scope.structural && !states && ofFormat(key.decodeText(), scope.glyphs.has(value) ? 'Differences' : ''))) found.names.push({ text: key.decodeText(), kind: states ? 'value' : 'key' })
      if (field && key.decodeText() === 'T' && (item instanceof PDFString || item instanceof PDFHexString)) {
        let text: string
        try { text = item.decodeText() } catch { walk(item, scope, found, depth + 1); continue }
        // A name that looks made up was no structure at 36de5bb either: it is searched like any string.
        if (isGeneratedName(text)) { walk(item, scope, found, depth + 1); continue }
        found.names.push({ raw: bytesToString(item.asBytes()), text, kind: 'field' })
        continue
      }
      if (scope.structural && item instanceof PDFString && formatString(value, key.decodeText(), item.asString())) continue
      walk(item, scope, found, depth + 1, key.decodeText())
    }
  }
}
const squeeze = (text: string) => text.replace(/\s+/g, '').toLocaleLowerCase('de')
const decodeName = (name: string) => name.replace(/#([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
/** Content with the whole names that are `word` or belong to the operators of a content stream blanked, outside strings only: what a string shows is always searched. */
function withoutName(content: string, word?: string): string {
  let out = '', i = 0
  while (i < content.length) {
    const c = content[i]
    if (c === '(') {
      let depth = 0, j = i
      for (; j < content.length; j++) {
        if (content[j] === '\\') { j++; continue }
        if (content[j] === '(') depth++
        else if (content[j] === ')' && --depth === 0) break
      }
      out += content.slice(i, j + 1); i = j + 1; continue
    }
    // A dictionary's << and >> are no hex string: read as one, the dictionary's first names would never be blanked.
    if (c === '<' && content[i + 1] === '<') { out += '<<'; i += 2; continue }
    if (c === '<') { const end = content.indexOf('>', i); const stop = end < 0 ? content.length : end + 1; out += content.slice(i, stop); i = stop; continue }
    if (c === '/') {
      let j = i + 1
      while (j < content.length && !/[\s\0/[\]<>(){}%]/.test(content[j])) j++
      const name = decodeName(content.slice(i + 1, j))
      out += word !== undefined && squeeze(name) === word || isContentName(name) ? '/' : content.slice(i, j); i = j; continue
    }
    out += c; i++
  }
  return out
}
/** A form field's name as the file writes it (`/T (Mieter)`, `/T <FEFF…>`) blanked when it is `word`. */
const withoutFieldName = (file: string, word: string) => file.replace(/\/T\s*(\((?:\\[\s\S]|[^\\)])*\)|<[\da-fA-F\s]*>)/g, (all, value: string) => {
  try {
    const text = value.startsWith('(') ? PDFString.of(value.slice(1, -1)).decodeText() : PDFHexString.of(value.slice(1, -1).replace(/\s+/g, '')).decodeText()
    return squeeze(text) === word ? '/T ()' : all
  } catch { return all }
})

/**
 * Drawing instructions with the brackets blanked that only delimit a literal string (`(zu Hause) Tj`): they are notation,
 * and a word read as „(zu“ would match every string that starts with „zu“. Brackets that belong to a string's text stay,
 * escaped (`\(zu`) or balanced inside it (`(bis (zu Hause))`), and so do those in a comment. Only for content streams:
 * elsewhere (XMP, leftovers in the file) a bracket is text.
 */
export function withoutDelimiters(content: string): string {
  let out = '', depth = 0, from = 0
  for (let i = 0; i < content.length; i++) {
    const c = content[i]
    if (depth && c === '\\') i++
    else if (!depth && c === '%') { while (i + 1 < content.length && content[i + 1] !== '\n' && content[i + 1] !== '\r') i++ }
    else if (c === '(' ? depth++ === 0 : c === ')' && depth > 0 && --depth === 0) { out += content.slice(from, i) + '\0'; from = i + 1 }
  }
  return out + content.slice(from)
}
const BRACKET = /[()]/

export function checkCanaries(doc: PDFDocument, file: Uint8Array, canaries: VerifyCanaries, texts: readonly StreamText[]): VerifyFinding[] {
  const words = deriveCanaries(canaries.texts), codes = (canaries.codes ?? []).filter(c => c.length >= 3).map(c => bytesToString(c))
  const forms = words.map(word => [...new Set([[...word].every(c => c.charCodeAt(0) < 256) ? word : '', utf16(word), utf8(word)].filter(Boolean))])
  const squeezed = words.map(squeeze)
  const findings: VerifyFinding[] = [], seen = new Set<string>()
  if (!words.length && !codes.length) return findings
  const report = (object: string, canary: number) => { const key = `${object}#${canary}`; if (!seen.has(key)) { seen.add(key); findings.push({ kind: 'canary', object, canary }) } }
  /** Words that are a key or a real field's name in the parsed file: only these occurrences are structure and left out. A key
   *  is also blanked as a whole name in content streams and leftovers, a field name as /T in leftovers; any other word, and a
   *  word that is only a value somewhere, is searched as before (a tag in a stream, /T of an old comment, /V /Positiv). */
  const scope = canaries.structural ? scopeOf(doc) : emptyScope(false)
  const keys = new Set<string>(), fieldNames = new Set<string>()
  if (canaries.structural) {
    const all: Found = { raw: [], text: [], names: [] }
    for (const [, object] of doc.context.enumerateIndirectObjects()) walk(object instanceof PDFRawStream ? object.dict : object, scope, all)
    for (const value of Object.values(doc.context.trailerInfo)) walk(value as PDFObject | undefined, scope, all)
    for (const name of all.names) if (name.kind === 'key') keys.add(squeeze(name.text)); else if (name.kind === 'field') fieldNames.add(squeeze(name.text))
  }
  const keyWord = squeezed.map(word => keys.has(word)), fieldWord = squeezed.map(word => fieldNames.has(word))
  /** Whether this occurrence is structure itself and so does not count: exactly canary `index` as a key, structural value or
   *  field name; or, when the word is such a structure name of the file, a structure name containing it (/Pages for „Page“).
   *  A field name that merely contains the word (MieterListe) and every value are searched. */
  const exempt = (name: Name, index: number) => !!canaries.structural && name.kind !== 'value' &&
    (squeeze(name.text) === squeezed[index] || name.kind === 'key' && keyWord[index] && squeeze(name.text).includes(squeezed[index]))
  /** `bytes`: byte strings (all encodings and codes are searched); `decoded`: Unicode text (the words themselves); `names`: names
   *  and field names, searched like both unless exempt; `content`: decoded streams; in content streams (`blank`) a key's whole
   *  names are blanked per word. */
  const search = (object: string, bytes: readonly string[], decoded: readonly string[], minimum = 0, names: Found['names'] = [], content: readonly string[] = [], blank = false) => {
    const plain = blank ? content.map(text => withoutName(text)) : content
    for (const [index, variants] of forms.entries()) {
      const counted = names.filter(name => !exempt(name, index))
      const named = blank && keyWord[index] ? content.map(text => withoutName(text, squeezed[index])) : plain
      const own = blank && BRACKET.test(words[index]) ? named.map(withoutDelimiters) : named
      if (variants.some(v => v.length >= minimum && (bytes.some(b => b.includes(v)) || own.some(b => b.includes(v)) || counted.some(n => n.raw?.includes(v))))
        || words[index].length >= minimum && (decoded.some(d => d.includes(words[index])) || counted.some(n => n.text.includes(words[index])))) report(object, index)
    }
    for (const [index, code] of codes.entries()) if (code.length >= minimum && [...bytes, ...content, ...names.flatMap(n => n.raw ?? [])].some(b => b.includes(code))) report(object, words.length + index)
  }
  const fontFiles = new Set<PDFRawStream>()
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || nameOf(object.lookup(PDFName.of('Type'))) !== 'FontDescriptor') continue
    for (const key of ['FontFile', 'FontFile2', 'FontFile3']) { const file = object.lookup(PDFName.of(key)); if (file instanceof PDFRawStream) fontFiles.add(file) }
  }
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    const where = `${ref.objectNumber} ${ref.generationNumber} R`, found: Found = { raw: [], text: [], names: [] }, content: string[] = []
    walk(object instanceof PDFRawStream ? object.dict : object, scope, found)
    if (object instanceof PDFRawStream && !binary(object, fontFiles)) {
      try {
        const decoded = decodeStream(object)
        const text = withoutGeneratedNames(latin1(decoded.bytes))
        content.push(scope.cmaps.has(object) ? withoutCMapFrame(text) : text)
      } catch (error) {
        findings.push({ kind: 'unreadable', where, message: error instanceof VerifyError ? error.message : 'Ein Datenstrom ist nicht lesbar.' })
      }
    } else if (object instanceof PDFRawStream) {
      try { decodeStream(object) } catch (error) { findings.push({ kind: 'unreadable', where, message: error instanceof VerifyError ? error.message : 'Ein Datenstrom ist nicht lesbar.' }) }
    }
    search(where, found.raw, found.text, 0, found.names, content, object instanceof PDFRawStream && scope.content.has(object))
  }
  const trailer: Found = { raw: [], text: [], names: [] }
  for (const value of Object.values(doc.context.trailerInfo)) walk(value as PDFObject | undefined, scope, trailer)
  search('Trailer', trailer.raw, trailer.text, 0, trailer.names)
  for (const stream of texts) search(stream.where, [stream.shown, stream.strings], [stream.text, stream.strings])
  // Leftovers outside the parsed objects (old revisions, garbage): only long patterns, short ones match compressed bytes by chance.
  // With `structural`, a key's whole names and a field's /T are blanked in the file too, each word for itself.
  const whole = withoutGeneratedNames(canaries.structural ? withoutFormatWords(latin1(file)) : latin1(file))
  if (!canaries.structural) search('Datei', [whole], [], 6)
  else {
    for (const [index] of forms.entries()) {
      let blanked = keyWord[index] ? withoutName(whole, squeezed[index]) : whole
      if (fieldWord[index]) blanked = withoutFieldName(blanked, squeezed[index])
      if (forms[index].some(v => v.length >= 6 && blanked.includes(v))) report('Datei', index)
    }
    for (const [index, code] of codes.entries()) if (code.length >= 6 && whole.includes(code)) report('Datei', words.length + index)
  }
  return findings
}
