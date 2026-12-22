// The names under which content addresses its layers and property lists (/Properties, used by BDC and DP). Most programs write
// „MC0“; one that writes a layer's title there would leave it in a redacted file, whose layers carry no names any more.
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFObject } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { bytesOf, latin1 } from '../sourceText/bytes'
import { MessageError, msg } from '../../i18n'

const key = PDFName.of
/** Says nothing: what programs count up. Anything else gets a new name, an account number or „Eva1987“ too. */
const NEUTRAL = /^(?:MC|OC|Pr|P|PL|R)\d{1,4}$/i
/** A name as its bytes, however it is escaped. */
const plain = (raw: string) => raw.slice(1).replace(/#([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
const unsafe = () => new MessageError(msg('export.unsafe'))

/** Gives every telling name of the kept pages (`indices`) a neutral one, in all dictionaries and all content alike: content
 *  without resources of its own uses those of the page that draws it, so a name has to mean the same everywhere. Runs after
 *  sanitizeRedactedSource, when nothing leads to a removed page any more. */
export function neutralPropertyNames(doc: PDFDocument, indices: ReadonlySet<number>): void {
  const { context } = doc, groups = new Set<PDFDict>(), streams = new Set<PDFRawStream>(), names = new Set<string>()
  const pages = doc.getPages().filter((_, index) => indices.has(index)), kept = new Set<PDFDict>(pages.map(page => page.node))
  const seen = new Set<PDFObject>(), stack: PDFObject[] = [...kept]
  const form = doc.catalog.lookup(key('AcroForm'))
  if (form) stack.push(form)
  /** Every stream below it is content, whether or not it says so: a viewer draws an appearance without /Subtype too. */
  const contentBelow = (value: PDFObject | undefined) => {
    const object = context.lookup(value)
    if (object instanceof PDFRawStream) { if (object.dict.lookup(key('Subtype')) !== key('Image')) streams.add(object) }
    else if (object instanceof PDFDict) for (const entry of object.values()) {
      const state = context.lookup(entry)
      if (state instanceof PDFRawStream) contentBelow(state)
      else if (state instanceof PDFDict) for (const drawing of state.values()) contentBelow(drawing)
    }
  }
  while (stack.length) {
    const value = context.lookup(stack.pop())
    if (!value || seen.has(value)) continue
    seen.add(value)
    if (value instanceof PDFArray) { stack.push(...value.asArray()); continue }
    const dict = value instanceof PDFRawStream ? value.dict : value
    if (!(dict instanceof PDFDict)) continue
    if (dict.lookup(key('Type')) === key('Page') && !kept.has(dict)) continue
    if (value instanceof PDFRawStream && (dict.lookup(key('Subtype')) === key('Form') || dict.has(key('PatternType')) || dict.has(key('Resources')) || dict.has(key('BBox')))) streams.add(value)
    const group = dict.lookup(key('Properties'))
    if (group instanceof PDFDict) groups.add(group)
    for (const drawn of ['AP', 'CharProcs', 'XObject']) contentBelow(dict.get(key(drawn)))
    for (const [name, entry] of dict.entries()) if (!(name === key('Parent') && kept.has(dict))) stack.push(entry)
  }
  for (const group of groups) for (const name of group.keys()) names.add(plain(name.toString()))
  const renamed = new Map<string, string>()
  let count = 0
  for (const name of names) {
    if (NEUTRAL.test(name)) continue
    while (names.has(`MC${count}`)) count++
    renamed.set(name, `MC${count++}`)
  }
  if (!renamed.size) return
  for (const group of groups) for (const [name, value] of group.entries()) {
    const next = renamed.get(plain(name.toString()))
    if (next) { group.delete(name); group.set(key(next), value) }
  }
  const textOf = (stream: PDFObject | undefined) => {
    if (!(stream instanceof PDFRawStream)) throw unsafe()
    try { return latin1(decodePDFRawStream(stream).decode()) } catch { throw unsafe() }
  }
  for (const page of pages) {
    const contents = page.node.lookup(key('Contents'))
    if (contents === undefined) continue
    // One operator may be spread over several streams.
    const parts = contents instanceof PDFArray ? contents.asArray().map(part => textOf(context.lookup(part))) : [textOf(contents)]
    const text = parts.join('\n'), next = rename(text, renamed)
    if (next !== text) page.node.set(key('Contents'), context.register(context.flateStream(bytesOf(next))))
  }
  for (const stream of streams) {
    const text = textOf(stream), next = rename(text, renamed)
    if (next === text) continue
    const ref = context.getObjectRef(stream), written = context.flateStream(bytesOf(next))
    if (!ref) throw unsafe()
    for (const [name, value] of stream.dict.entries()) if (!['Length', 'Filter', 'DecodeParms', 'DL'].includes(name.decodeText())) written.dict.set(name, value)
    context.assign(ref, written)
  }
}

function rename(text: string, renamed: ReadonlyMap<string, string>): string {
  if (!/\b(?:BDC|DP)\b/.test(text)) return text
  let tokens: ContentToken[]
  try { tokens = contentTokens(text, 0, { length: 64_000_000, tokens: 16_000_000, string: 64_000_000 }) } catch { throw unsafe() }
  let output = '', from = 0
  tokens.forEach((token, index) => {
    const operand = tokens[index - 1]
    if (token.kind !== 'operator' || (token.raw !== 'BDC' && token.raw !== 'DP') || operand?.kind !== 'name') return
    const next = renamed.get(plain(operand.raw))
    if (!next) return
    output += `${text.slice(from, operand.start)}/${next}`
    from = operand.end
  })
  return output + text.slice(from)
}
