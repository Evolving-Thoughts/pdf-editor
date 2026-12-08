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
function walk(value: PDFObject | undefined, context: PDFDocument['context'], raw: string[], text: string[], depth = 0) {
  if (depth > 32 || value === undefined) return
  if (value instanceof PDFString || value instanceof PDFHexString) { raw.push(bytesToString(value.asBytes())); try { text.push(value.decodeText()) } catch { /* raw bytes are searched */ } }
  else if (value instanceof PDFName) { if (!isGeneratedName(value.decodeText())) text.push(value.decodeText()) }
  else if (value instanceof PDFArray) for (const item of value.asArray()) walk(item, context, raw, text, depth + 1)
  else if (value instanceof PDFDict) for (const [key, item] of value.entries()) { if (!isGeneratedName(key.decodeText())) text.push(key.decodeText()); walk(item, context, raw, text, depth + 1) }
}

export function checkCanaries(doc: PDFDocument, file: Uint8Array, canaries: VerifyCanaries, texts: readonly StreamText[]): VerifyFinding[] {
  const words = deriveCanaries(canaries.texts), codes = (canaries.codes ?? []).filter(c => c.length >= 3).map(c => bytesToString(c))
  const forms = words.map(word => [...new Set([[...word].every(c => c.charCodeAt(0) < 256) ? word : '', utf16(word), utf8(word)].filter(Boolean))])
  const findings: VerifyFinding[] = [], seen = new Set<string>()
  if (!words.length && !codes.length) return findings
  const report = (object: string, canary: number) => { const key = `${object}#${canary}`; if (!seen.has(key)) { seen.add(key); findings.push({ kind: 'canary', object, canary }) } }
  /** `bytes`: byte strings (all encodings and codes are searched); `decoded`: Unicode text (the words themselves). */
  const search = (object: string, bytes: readonly string[], decoded: readonly string[], minimum = 0) => {
    for (const [index, variants] of forms.entries()) if (variants.some(v => v.length >= minimum && bytes.some(b => b.includes(v))) || words[index].length >= minimum && decoded.some(d => d.includes(words[index]))) report(object, index)
    for (const [index, code] of codes.entries()) if (code.length >= minimum && bytes.some(b => b.includes(code))) report(object, words.length + index)
  }
  const fontFiles = new Set<PDFRawStream>()
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || nameOf(object.lookup(PDFName.of('Type'))) !== 'FontDescriptor') continue
    for (const key of ['FontFile', 'FontFile2', 'FontFile3']) { const file = object.lookup(PDFName.of(key)); if (file instanceof PDFRawStream) fontFiles.add(file) }
  }
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    const where = `${ref.objectNumber} ${ref.generationNumber} R`, raw: string[] = [], text: string[] = []
    walk(object instanceof PDFRawStream ? object.dict : object, doc.context, raw, text)
    if (object instanceof PDFRawStream && !binary(object, fontFiles)) {
      try {
        const decoded = decodeStream(object)
        raw.push(withoutGeneratedNames(latin1(decoded.bytes)))
      } catch (error) {
        findings.push({ kind: 'unreadable', where, message: error instanceof VerifyError ? error.message : 'Ein Datenstrom ist nicht lesbar.' })
      }
    } else if (object instanceof PDFRawStream) {
      try { decodeStream(object) } catch (error) { findings.push({ kind: 'unreadable', where, message: error instanceof VerifyError ? error.message : 'Ein Datenstrom ist nicht lesbar.' }) }
    }
    search(where, raw, text)
  }
  const trailerRaw: string[] = [], trailerText: string[] = []
  for (const value of Object.values(doc.context.trailerInfo)) walk(value as PDFObject | undefined, doc.context, trailerRaw, trailerText)
  search('Trailer', trailerRaw, trailerText)
  for (const stream of texts) search(stream.where, [stream.shown, stream.strings], [stream.text, stream.strings])
  // Leftovers outside the parsed objects (old revisions, garbage): only long patterns, short ones match compressed bytes by chance.
  search('Datei', [withoutGeneratedNames(latin1(file))], [], 6)
  return findings
}
