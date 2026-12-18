/** Canary check: text read under the areas before removal must not occur in any decompressed object of the output. */
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFDocument, type PDFObject } from 'pdf-lib'
import { nameOf } from './fonts'
import type { StreamText } from './paint'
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
export const isGeneratedName = (name: string) => GENERATED.test(name)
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
/** What one object holds: byte strings, Unicode text, and names (keys, name values, form field names) with their bytes. */
interface Found { raw: string[]; text: string[]; names: { raw?: string; text: string }[] }
/** A form field (or its widget): its /T is the field's name, not text the person wrote. A comment's /T is its author. */
const isField = (dict: PDFDict) => dict.has(PDFName.of('FT')) || dict.has(PDFName.of('Kids')) || nameOf(dict.lookup(PDFName.of('Subtype'))) === 'Widget'
function walk(value: PDFObject | undefined, context: PDFDocument['context'], found: Found, depth = 0) {
  if (depth > 32 || value === undefined) return
  if (value instanceof PDFString || value instanceof PDFHexString) { found.raw.push(bytesToString(value.asBytes())); try { found.text.push(value.decodeText()) } catch { /* raw bytes are searched */ } }
  else if (value instanceof PDFName) { if (!isGeneratedName(value.decodeText())) found.names.push({ text: value.decodeText() }) }
  else if (value instanceof PDFArray) for (const item of value.asArray()) walk(item, context, found, depth + 1)
  else if (value instanceof PDFDict) {
    const field = isField(value)
    for (const [key, item] of value.entries()) {
      if (!isGeneratedName(key.decodeText())) found.names.push({ text: key.decodeText() })
      if (field && key.decodeText() === 'T' && (item instanceof PDFString || item instanceof PDFHexString)) {
        let text: string
        try { text = item.decodeText() } catch { walk(item, context, found, depth + 1); continue }
        // A name that looks made up was no structure at 36de5bb either: it is searched like any string.
        if (isGeneratedName(text)) { walk(item, context, found, depth + 1); continue }
        found.names.push({ raw: bytesToString(item.asBytes()), text })
        continue
      }
      walk(item, context, found, depth + 1)
    }
  }
}
const squeeze = (text: string) => text.replace(/\s+/g, '').toLocaleLowerCase('de')
const decodeName = (name: string) => name.replace(/#([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
/** Content with the whole names that are `word` blanked, outside strings only: what a string shows is always searched. */
function withoutName(content: string, word: string): string {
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
    if (c === '<' && content[i + 1] !== '<') { const end = content.indexOf('>', i); const stop = end < 0 ? content.length : end + 1; out += content.slice(i, stop); i = stop; continue }
    if (c === '/') {
      let j = i + 1
      while (j < content.length && !/[\s\0/[\]<>(){}%]/.test(content[j])) j++
      out += squeeze(decodeName(content.slice(i + 1, j))) === word ? '/' : content.slice(i, j); i = j; continue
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

export function checkCanaries(doc: PDFDocument, file: Uint8Array, canaries: VerifyCanaries, texts: readonly StreamText[]): VerifyFinding[] {
  const words = deriveCanaries(canaries.texts), codes = (canaries.codes ?? []).filter(c => c.length >= 3).map(c => bytesToString(c))
  const forms = words.map(word => [...new Set([[...word].every(c => c.charCodeAt(0) < 256) ? word : '', utf16(word), utf8(word)].filter(Boolean))])
  const squeezed = words.map(squeeze)
  const findings: VerifyFinding[] = [], seen = new Set<string>()
  if (!words.length && !codes.length) return findings
  const report = (object: string, canary: number) => { const key = `${object}#${canary}`; if (!seen.has(key)) { seen.add(key); findings.push({ kind: 'canary', object, canary }) } }
  /** Words that are a whole name or field name of the parsed file: only these get their structural occurrence left out; for any
   *  other word a name elsewhere (a tag in a stream, /T in leftovers) is no structure of this file and is searched as before. */
  const named = new Set<string>()
  if (canaries.structural) {
    const all: Found = { raw: [], text: [], names: [] }
    for (const [, object] of doc.context.enumerateIndirectObjects()) walk(object instanceof PDFRawStream ? object.dict : object, doc.context, all)
    for (const value of Object.values(doc.context.trailerInfo)) walk(value as PDFObject | undefined, doc.context, all)
    for (const name of all.names) named.add(squeeze(name.text))
  }
  const structuralWord = squeezed.map(word => named.has(word))
  /** Whether a name is exactly canary `index`, the one occurrence that does not count (`structural`). */
  const exempt = (name: string, index: number) => structuralWord[index] && squeeze(name) === squeezed[index]
  /** `bytes`: byte strings (all encodings and codes are searched); `decoded`: Unicode text (the words themselves); `names`: names
   *  and field names, searched like both unless exempt; `content`: decoded streams, where exempt names are blanked per word. */
  const search = (object: string, bytes: readonly string[], decoded: readonly string[], minimum = 0, names: Found['names'] = [], content: readonly string[] = []) => {
    for (const [index, variants] of forms.entries()) {
      const counted = names.filter(name => !exempt(name.text, index))
      const own = structuralWord[index] ? content.map(text => withoutName(text, squeezed[index])) : content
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
    walk(object instanceof PDFRawStream ? object.dict : object, doc.context, found)
    if (object instanceof PDFRawStream && !binary(object, fontFiles)) {
      try {
        const decoded = decodeStream(object)
        content.push(withoutGeneratedNames(latin1(decoded.bytes)))
      } catch (error) {
        findings.push({ kind: 'unreadable', where, message: error instanceof VerifyError ? error.message : 'Ein Datenstrom ist nicht lesbar.' })
      }
    } else if (object instanceof PDFRawStream) {
      try { decodeStream(object) } catch (error) { findings.push({ kind: 'unreadable', where, message: error instanceof VerifyError ? error.message : 'Ein Datenstrom ist nicht lesbar.' }) }
    }
    search(where, found.raw, found.text, 0, found.names, content)
  }
  const trailer: Found = { raw: [], text: [], names: [] }
  for (const value of Object.values(doc.context.trailerInfo)) walk(value as PDFObject | undefined, doc.context, trailer)
  search('Trailer', trailer.raw, trailer.text, 0, trailer.names)
  for (const stream of texts) search(stream.where, [stream.shown, stream.strings], [stream.text, stream.strings])
  // Leftovers outside the parsed objects (old revisions, garbage): only long patterns, short ones match compressed bytes by chance.
  // With `structural`, an exempt word's whole names and field names are blanked in the file too, each word for itself.
  const whole = withoutGeneratedNames(latin1(file))
  if (!canaries.structural) search('Datei', [whole], [], 6)
  else {
    for (const [index] of forms.entries()) {
      const blanked = structuralWord[index] ? withoutFieldName(withoutName(whole, squeezed[index]), squeezed[index]) : whole
      if (forms[index].some(v => v.length >= 6 && blanked.includes(v))) report('Datei', index)
    }
    for (const [index, code] of codes.entries()) if (code.length >= 6 && whole.includes(code)) report('Datei', words.length + index)
  }
  return findings
}
