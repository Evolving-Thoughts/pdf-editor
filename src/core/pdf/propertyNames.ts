// The names under which content addresses its layers and property lists (/Properties, used by BDC and DP). Most programs write
// „MC0“; one that writes a layer's title there would leave it in a redacted file, whose layers carry no names any more.
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFObject } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { bytesOf, latin1 } from '../sourceText/bytes'
import { MessageError, msg } from '../../i18n'

const key = PDFName.of
/** Says nothing: a few letters and a number, as programs count them up. */
const NEUTRAL = /^[A-Za-z]{1,3}\d+$/
/** A name as its bytes, however it is escaped. */
const plain = (raw: string) => raw.slice(1).replace(/#([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
const unsafe = () => new MessageError(msg('export.unsafe'))

/** Gives every telling name a neutral one, in all dictionaries and all content alike: content without resources of its own uses
 *  those of the page that draws it, so a name has to mean the same everywhere. */
export function neutralPropertyNames(doc: PDFDocument): void {
  const { context } = doc, groups = new Set<PDFDict>(), streams = new Set<PDFRawStream>(), names = new Set<string>()
  for (const [, object] of context.enumerateIndirectObjects()) {
    const stack: PDFObject[] = [object]
    while (stack.length) {
      const value = stack.pop()!
      if (value instanceof PDFRawStream) {
        const { dict } = value
        if (dict.lookup(key('Subtype')) === key('Form') || dict.has(key('PatternType'))) streams.add(value)
        stack.push(dict)
      } else if (value instanceof PDFArray) stack.push(...value.asArray())
      else if (value instanceof PDFDict) {
        const group = value.lookup(key('Properties'))
        if (group instanceof PDFDict) groups.add(group)
        const glyphs = value.lookup(key('CharProcs'))
        if (glyphs instanceof PDFDict) for (const glyph of glyphs.values()) { const stream = context.lookup(glyph); if (stream instanceof PDFRawStream) streams.add(stream) }
        stack.push(...value.values())
      }
    }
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
  for (const page of doc.getPages()) {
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
  try { tokens = contentTokens(text, 0, { length: 64_000_000, tokens: 16_000_000 }) } catch { throw unsafe() }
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
