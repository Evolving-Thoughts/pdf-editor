// The names under which content addresses its layers and property lists (/Properties, used by BDC and DP). Most programs write
// „MC0“; one that writes a layer's title there would leave it in a redacted file, whose layers carry no names any more.
// The same goes for the tags of marked content (`/Akte_Meier BMC`): a redacted file has no structure tree that gives them a meaning.
// Names of fonts and other resources mostly say nothing; they change only where they hold a redacted word (`withoutTellingNames`).
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFHexString, PDFString, type PDFContext, type PDFObject } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { bytesOf, latin1 } from '../sourceText/bytes'
import { dropUnreachable } from '../redaction/remove'
import { MessageError, msg } from '../../i18n'

const key = PDFName.of
/** Says nothing: what programs count up. Anything else gets a new name, an account number or „Eva1987“ too. */
const NEUTRAL = /^(?:MC|OC|Pr|P|PL|R)\d{1,4}$/i
/** A name as its bytes, however it is escaped. */
const plain = (raw: string) => raw.slice(1).replace(/#([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
const unsafe = () => new MessageError(msg('export.unsafe'))

/** Tags that mean something without a structure tree: decoration, text with a replacement or a language, a layer, a field's text. */
const TAGS = new Set(['Artifact', 'Span', 'OC', 'Tx'])
const RESOURCES = ['Font', 'XObject', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading', 'Properties']
/** The operators that call a resource by name; the name is their last or, for a font, their first operand. */
const CALLS = new Set(['Tf', 'Do', 'gs', 'CS', 'cs', 'SCN', 'scn', 'sh', 'BDC', 'DP'])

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
  for (const group of groups) for (const [name, value] of group.entries()) {
    const next = renamed.get(plain(name.toString()))
    if (next) { group.delete(name); group.set(key(next), value) }
  }
  rewrite(context, pages.map(page => page.node), streams, text => rename(text, renamed))
}

const textOf = (stream: PDFObject | undefined) => {
  if (!(stream instanceof PDFRawStream)) throw unsafe()
  try { return latin1(decodePDFRawStream(stream).decode()) } catch { throw unsafe() }
}
/** Puts the content of the pages and the other drawings through `change`. */
function rewrite(context: PDFContext, pages: readonly PDFDict[], streams: Iterable<PDFRawStream>, change: (text: string) => string): void {
  for (const page of pages) {
    const contents = page.lookup(key('Contents'))
    if (contents === undefined) continue
    // One operator may be spread over several streams.
    const parts = contents instanceof PDFArray ? contents.asArray().map(part => textOf(context.lookup(part))) : [textOf(contents)]
    const text = parts.join('\n'), next = change(text)
    if (next !== text) page.set(key('Contents'), context.register(context.flateStream(bytesOf(next))))
  }
  for (const stream of streams) {
    const text = textOf(stream), next = change(text)
    if (next === text) continue
    const ref = context.getObjectRef(stream), written = context.flateStream(bytesOf(next))
    if (!ref) throw unsafe()
    for (const [name, value] of stream.dict.entries()) if (!['Length', 'Filter', 'DecodeParms', 'DL'].includes(name.decodeText())) written.dict.set(name, value)
    context.assign(ref, written)
  }
}

function rename(text: string, renamed: ReadonlyMap<string, string>): string {
  if (!/\b(?:BDC|DP|BMC|MP)\b/.test(text)) return text
  let tokens: ContentToken[]
  try { tokens = contentTokens(text, 0, { length: 64_000_000, tokens: 16_000_000, string: 64_000_000 }) } catch { throw unsafe() }
  let output = '', from = 0
  const put = (operand: ContentToken | undefined, next: string | undefined) => {
    if (operand?.kind !== 'name' || !next) return
    output += `${text.slice(from, operand.start)}/${next}`
    from = operand.end
  }
  tokens.forEach((token, index) => {
    if (token.kind !== 'operator') return
    const listed = token.raw === 'BDC' || token.raw === 'DP'
    if (!listed && token.raw !== 'BMC' && token.raw !== 'MP') return
    const tag = tokens[index - (listed ? 2 : 1)], list = tokens[index - 1]
    if (tag?.kind === 'name' && !TAGS.has(plain(tag.raw))) put(tag, 'Span')
    if (listed && list?.kind === 'name') put(list, renamed.get(plain(list.raw)))
  })
  return output + text.slice(from)
}

const squeeze = (text: string) => text.replace(/[\s_-]+/g, '').toLocaleLowerCase('de')
/** A name as text: PDF names are UTF-8 by convention, older programs write Latin-1. */
function readings(raw: string): string[] {
  const bytes = plain(raw)
  try { return [bytes, new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes, c => c.charCodeAt(0)))] } catch { return [bytes] }
}
const FONT_NAMES = ['BaseFont', 'FontName'].map(name => key(name))

/**
 * The finished file without the redacted words (`words`) in names a program made up: what content calls its fonts, drawings and
 * colours, and the names of embedded fonts. One that is not embedded keeps its name, a viewer looks it up by it.
 * Undefined when there is nothing to change.
 */
export async function withoutTellingNames(bytes: Uint8Array, words: readonly string[]): Promise<Uint8Array | undefined> {
  const wanted = words.map(squeeze).filter(word => word.length >= 3)
  const tells = (raw: string) => readings(raw).some(text => { const own = squeeze(text); return wanted.some(word => own.includes(word)) })
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), { context } = doc
  const groups = new Set<PDFDict>(), fonts = new Set<PDFDict>(), pages = new Set<PDFDict>(), streams = new Set<PDFRawStream>(), appearances = new Set<PDFDict>(), all = new Set<string>()
  const seen = new Set<PDFObject>()
  const drawing = (value: PDFObject | undefined) => { const found = context.lookup(value); if (found instanceof PDFRawStream && found.dict.lookup(key('Subtype')) !== key('Image')) streams.add(found) }
  const visit = (value: PDFObject) => {
    if (seen.has(value)) return
    seen.add(value)
    if (value instanceof PDFArray) { value.asArray().forEach(visit); return }
    const dict = value instanceof PDFRawStream ? value.dict : value
    if (!(dict instanceof PDFDict)) return
    if (value instanceof PDFRawStream && (dict.lookup(key('Subtype')) === key('Form') || dict.has(key('PatternType')))) streams.add(value)
    if (dict.lookup(key('Type')) === key('Page')) pages.add(dict)
    if (FONT_NAMES.some(name => dict.lookup(name) instanceof PDFName)) fonts.add(dict)
    if (dict.has(key('DA'))) appearances.add(dict)
    for (const resources of ['Resources', 'DR']) {
      const own = dict.lookup(key(resources))
      if (own instanceof PDFDict) for (const kind of RESOURCES) { const group = own.lookup(key(kind)); if (group instanceof PDFDict) groups.add(group) }
    }
    const procs = dict.lookup(key('CharProcs')), look = dict.lookup(key('AP'))
    if (procs instanceof PDFDict) procs.values().forEach(drawing)
    if (look instanceof PDFDict) for (const entry of look.values()) { drawing(entry); const states = context.lookup(entry); if (states instanceof PDFDict) states.values().forEach(drawing) }
    dict.values().forEach(visit)
  }
  for (const [, object] of context.enumerateIndirectObjects()) visit(object)

  const renamed = new Map<string, string>()
  let count = 0
  for (const group of groups) for (const name of group.keys()) all.add(plain(name.toString()))
  for (const group of groups) for (const name of group.keys()) {
    const raw = name.toString()
    if (renamed.has(plain(raw)) || !tells(raw)) continue
    while (all.has(`N${count}`)) count++
    renamed.set(plain(raw), `N${count++}`)
  }
  const embedded = (dict: PDFDict): boolean => {
    const kids = dict.lookup(key('DescendantFonts')), below = kids instanceof PDFArray ? context.lookup(kids.get(0)) : undefined
    const holder = below instanceof PDFDict ? below : dict, own = holder.lookup(key('FontDescriptor')), descriptor = own instanceof PDFDict ? own : holder
    return ['FontFile', 'FontFile2', 'FontFile3'].some(file => descriptor.has(key(file)))
  }
  const typefaces = new Map<string, string>()
  for (const dict of fonts) if (embedded(dict)) for (const name of [...FONT_NAMES, key('FontFamily')]) {
    const value = dict.lookup(name), raw = value instanceof PDFName ? value.toString() : value instanceof PDFString || value instanceof PDFHexString ? `/${value.decodeText()}` : undefined
    if (raw === undefined || !tells(raw)) continue
    if (!(value instanceof PDFName)) { dict.delete(name); typefaces.set(raw, ''); continue }
    // The six letters before it say that the font is a part of the whole one.
    const next = typefaces.get(raw) ?? `${/^\/([A-Z]{6}\+)/.exec(raw)?.[1] ?? ''}Font${typefaces.size + 1}`
    typefaces.set(raw, next)
    dict.set(name, key(next))
  }
  if (!renamed.size && !typefaces.size) return undefined
  if (renamed.size) {
    for (const group of groups) for (const [name, value] of group.entries()) {
      const next = renamed.get(plain(name.toString()))
      if (next) { group.delete(name); group.set(key(next), value) }
    }
    const change = (text: string) => recall(text, renamed)
    for (const dict of appearances) {
      const value = dict.lookup(key('DA'))
      if (!(value instanceof PDFString || value instanceof PDFHexString)) continue
      const text = value.decodeText(), next = change(text)
      if (next !== text) dict.set(key('DA'), PDFString.of(next))
    }
    rewrite(context, [...pages], streams, change)
    // The content under its old names must not stay behind.
    dropUnreachable(doc)
  }
  return new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }))
}

/** Content that calls its resources by their new names. */
function recall(text: string, renamed: ReadonlyMap<string, string>): string {
  let tokens: ContentToken[]
  try { tokens = contentTokens(text, 0, { length: 64_000_000, tokens: 16_000_000, string: 64_000_000 }) } catch { throw unsafe() }
  let output = '', from = 0
  tokens.forEach((token, index) => {
    if (token.kind !== 'operator' || !CALLS.has(token.raw)) return
    const operand = tokens[index - (token.raw === 'Tf' ? 2 : 1)], next = operand?.kind === 'name' ? renamed.get(plain(operand.raw)) : undefined
    if (!operand || !next) return
    output += `${text.slice(from, operand.start)}/${next}`
    from = operand.end
  })
  return output + text.slice(from)
}
