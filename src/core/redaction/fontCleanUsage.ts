/**
 * Which codes every font shows in the whole output file (T26.2b): page
 * contents, form XObjects, soft-mask groups, annotation appearances (all states)
 * and the glyph procedures of shown Type3 codes. The form defaults (DR/DA) select
 * a font but show nothing. Anything that could show text without being read
 * fails: a font's use is never guessed as "unused".
 */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFDocument, type PDFObject, type PDFPageLeaf } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { MAC_ROMAN_ENCODING, STANDARD_ENCODING, WIN_ANSI_ENCODING } from '../sourceText/fontTables'
import { readCMap, splitCodes, type CMapRange } from './fontCleanCMap'
import { FontProgramError } from './fontCleanTypes'
import { Fallback } from './removePlan'
import { decode, latin1 } from './removeStreams'
import { msg, type Msg } from '../../i18n'

export interface FontUse { codes: Set<number>; pages: Set<number> }
const USAGE_LIMIT = 64 * 1024 * 1024
const TOKEN_LIMITS = { length: USAGE_LIMIT, tokens: 20_000_000 }
const OPERATORS = new Set('b B b* B* BDC BMC BT BX c cm CS cs d d0 d1 Do DP EMC ET EX f F f* G g gs h i j J K k l m M MP n q Q re RG rg ri s S SC SCN sc scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y \' " BI'.split(' '))
const SHOW = new Set(['Tj', 'TJ', "'", '"'])
const name = (key: string) => PDFName.of(key)
const nameOf = (v: PDFObject | undefined) => v instanceof PDFName ? v.decodeText() : undefined
const usage = (message: Msg): never => { throw new FontProgramError('usage', message) }

/** Decoded bytes of a stream for the cleaner; anything unusual is a usage failure. */
export function streamData(stream: PDFRawStream, limit = USAGE_LIMIT): Uint8Array {
  try { return decode(stream, limit, 'content-too-large', 'unknown-operator') } catch (error) {
    if (error instanceof Fallback) usage(msg('redaction.stream.cannotReadBecause', error.msg))
    throw error
  }
}
/** How shown bytes split into codes for a font. */
function codeSplitter(font: PDFDict): (bytes: Uint8Array) => number[] {
  if (nameOf(font.lookup(name('Subtype'))) !== 'Type0') return bytes => Array.from(bytes)
  const encoding = font.lookup(name('Encoding')), id = nameOf(encoding)
  let ranges: CMapRange[] = [{ bytes: 2, low: 0, high: 0xffff }]
  if (id !== 'Identity-H' && id !== 'Identity-V') {
    if (!(encoding instanceof PDFRawStream)) return usage(msg('redaction.cmap.notSupported', id ?? '?'))
    const cmap = readCMap(latin1(streamData(encoding, 4 << 20)))
    if (!cmap.codespace.length) usage(msg('redaction.cmap.hasNoCodeRange'))
    ranges = cmap.codespace
  }
  return bytes => splitCodes(bytes, ranges)
}

interface Walk { doc: PDFDocument; uses: Map<PDFDict, FontUse>; splitters: Map<PDFDict, (b: Uint8Array) => number[]>; procs: Set<PDFRawStream>; patterns: Set<PDFRawStream> }

function walkStream(w: Walk, bytes: Uint8Array, resources: PDFDict | undefined, page: number | undefined, depth: number, noText = false) {
  if (depth > 12) usage(msg('redaction.content.nestedTooDeeply'))
  let tokens: ContentToken[]
  try { tokens = contentTokens(latin1(bytes), 0, TOKEN_LIMITS) } catch { return usage(msg('redaction.content.streamCannotRead')) }
  const resource = (category: string, key: string | undefined) => { const group = resources?.lookup(name(category)); return key && group instanceof PDFDict ? group.lookup(name(key)) : undefined }
  const keyOf = (t: ContentToken | undefined) => t?.kind === 'name' ? PDFName.of(t.raw.slice(1).replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))).decodeText() : undefined
  const stack: (PDFDict | undefined)[] = []
  let font: PDFDict | undefined, compat = 0
  const operands: ContentToken[] = []
  const show = (data: Uint8Array) => {
    if (noText) usage(msg('redaction.content.patternShowsText'))
    if (!font) return usage(msg('redaction.content.textWithoutSelectedFont'))
    let split = w.splitters.get(font)
    if (!split) w.splitters.set(font, split = codeSplitter(font))
    let use = w.uses.get(font)
    if (!use) w.uses.set(font, use = { codes: new Set(), pages: new Set() })
    if (page !== undefined) use.pages.add(page)
    for (const code of split(data)) {
      if (use.codes.has(code)) continue
      use.codes.add(code)
      if (nameOf(font.lookup(name('Subtype'))) === 'Type3') walkType3(w, font, code, resources, page, depth)
    }
  }
  // Tiling patterns are content too; text in them is not followed, so it fails.
  const patterns = resources?.lookup(name('Pattern'))
  if (patterns instanceof PDFDict) for (const value of patterns.values()) {
    const p = w.doc.context.lookup(value)
    if (p instanceof PDFRawStream && !w.patterns.has(p)) { w.patterns.add(p); const own = p.dict.lookup(name('Resources')); walkStream(w, streamData(p), own instanceof PDFDict ? own : resources, page, depth + 1, true) }
  }
  for (const t of tokens) {
    if (t.kind !== 'operator' || t.raw === 'true' || t.raw === 'false' || t.raw === 'null') { operands.push(t); continue }
    const op = t.raw
    if (!OPERATORS.has(op) && !compat) usage(msg('redaction.content.unknownOperator', op))
    if (op === 'BX') compat++
    else if (op === 'EX') compat = Math.max(0, compat - 1)
    else if (op === 'q') stack.push(font)
    else if (op === 'Q') font = stack.length ? stack.pop() : font
    else if (op === 'Tf') {
      const dict = resource('Font', keyOf(operands[0]))
      if (!(dict instanceof PDFDict)) usage(msg('redaction.font.namedMissing', keyOf(operands[0]) ?? '?'))
      font = dict as PDFDict
    } else if (op === 'gs') {
      const state = resource('ExtGState', keyOf(operands[0]))
      if (!(state instanceof PDFDict)) usage(msg('redaction.content.graphicsStateMissing'))
      const f = (state as PDFDict).lookup(name('Font'))
      if (f instanceof PDFArray) { const dict = w.doc.context.lookup(f.get(0)); if (dict instanceof PDFDict) font = dict }
      const mask = (state as PDFDict).lookup(name('SMask')), group = mask instanceof PDFDict ? mask.lookup(name('G')) : undefined
      if (group instanceof PDFRawStream) { const own = group.dict.lookup(name('Resources')); walkStream(w, streamData(group), own instanceof PDFDict ? own : resources, page, depth + 1) }
    } else if (SHOW.has(op)) {
      const last = operands[operands.length - 1]
      if (op === 'TJ') { if (last?.kind !== 'array' || !last.items) usage(msg('redaction.content.tjWithoutArray')); for (const item of last!.items!) if (item.kind === 'string' && item.bytes) show(item.bytes) }
      else { if (last?.kind !== 'string' || !last.bytes) usage(msg('redaction.content.operatorWithoutText', op)); show(last!.bytes!) }
    } else if (op === 'Do') {
      const object = resource('XObject', keyOf(operands[0]))
      if (!(object instanceof PDFRawStream)) usage(msg('redaction.file.objectMissing', keyOf(operands[0]) ?? '?'))
      const subtype = nameOf((object as PDFRawStream).dict.lookup(name('Subtype')))
      if (subtype === 'Form') { const own = (object as PDFRawStream).dict.lookup(name('Resources')); walkStream(w, streamData(object as PDFRawStream), own instanceof PDFDict ? own : resources, page, depth + 1, noText) }
      else if (subtype !== 'Image') usage(msg('redaction.file.unsupportedObject', subtype ?? '?'))
    }
    operands.length = 0
  }
}
/** Code → glyph name as far as the PDF says it (named base encoding and Differences); the program's own encoding is read elsewhere. */
export function encodingNames(font: PDFDict): { names: (string | undefined)[]; differences: Map<number, string> } {
  const encoding = font.lookup(name('Encoding'))
  const baseName = encoding instanceof PDFDict ? nameOf(encoding.lookup(name('BaseEncoding'))) : nameOf(encoding)
  const base = baseName === 'WinAnsiEncoding' ? WIN_ANSI_ENCODING : baseName === 'MacRomanEncoding' ? MAC_ROMAN_ENCODING : baseName === 'StandardEncoding' ? STANDARD_ENCODING : undefined
  const names: (string | undefined)[] = Array.from({ length: 256 }, (_, code) => base?.[code]), differences = new Map<number, string>()
  const diffs = encoding instanceof PDFDict ? encoding.lookup(name('Differences')) : undefined
  if (diffs instanceof PDFArray) {
    let code = 0
    for (const item of diffs.asArray().map(v => font.context.lookup(v))) {
      if (item instanceof PDFNumber) code = item.asNumber()
      else if (item instanceof PDFName) { if (code >= 0 && code < 256) { names[code] = item.decodeText(); differences.set(code, item.decodeText()) } code++ }
    }
  }
  return { names, differences }
}
function walkType3(w: Walk, font: PDFDict, code: number, inherited: PDFDict | undefined, page: number | undefined, depth: number) {
  const procs = font.lookup(name('CharProcs')), glyph = encodingNames(font).names[code]
  if (!(procs instanceof PDFDict)) return usage(msg('redaction.font.type3FontWithoutCharprocs'))
  const proc = glyph ? procs.lookup(name(glyph)) : undefined
  if (!(proc instanceof PDFRawStream) || w.procs.has(proc)) return
  w.procs.add(proc)
  const own = font.lookup(name('Resources'))
  walkStream(w, streamData(proc), own instanceof PDFDict ? own : inherited, page, depth + 1)
}

/** Codes per font dictionary, with the page indices that show them. */
export function collectUsage(doc: PDFDocument): Map<PDFDict, FontUse> {
  const w: Walk = { doc, uses: new Map(), splitters: new Map(), procs: new Set(), patterns: new Set() }
  doc.getPages().forEach((page, index) => {
    try { walkPage(w, page.node, index) } catch (error) {
      if (error instanceof FontProgramError) throw new FontProgramError(error.reason, error.msg, index)
      throw error
    }
  })
  return w.uses
}
function walkPage(w: Walk, node: PDFPageLeaf, index: number) {
  const doc = w.doc, contents = node.lookup(name('Contents'))
  const parts = contents instanceof PDFArray ? contents.asArray().map(v => doc.context.lookup(v)) : contents === undefined ? [] : [contents]
  const chunks = parts.map(part => part instanceof PDFRawStream ? streamData(part) : usage(msg('redaction.content.streamMissing')))
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length + 1, 0))
  let at = 0
  for (const c of chunks) { bytes.set(c, at); bytes[at + c.length] = 10; at += c.length + 1 }
  walkStream(w, bytes, node.Resources(), index, 0)
  const annots = node.lookup(name('Annots'))
  if (!(annots instanceof PDFArray)) return
  for (const ref of annots.asArray()) {
    const annot = doc.context.lookup(ref), ap = annot instanceof PDFDict ? annot.lookup(name('AP')) : undefined
    if (!(ap instanceof PDFDict)) continue
    for (const key of ['N', 'R', 'D']) {
      const value = ap.lookup(name(key))
      const forms = value instanceof PDFRawStream ? [value] : value instanceof PDFDict ? value.values().map(v => doc.context.lookup(v)).filter((v): v is PDFRawStream => v instanceof PDFRawStream) : []
      for (const form of forms) { const own = form.dict.lookup(name('Resources')); walkStream(w, streamData(form), own instanceof PDFDict ? own : undefined, index, 1) }
    }
  }
}

const inherited = (field: PDFDict, key: string): PDFObject | undefined => {
  for (let at: PDFDict | undefined = field, depth = 0; at && depth < 32; depth++) {
    const value = at.lookup(name(key))
    if (value !== undefined) return value
    const parent: PDFObject | undefined = at.lookup(name('Parent'))
    at = parent instanceof PDFDict ? parent : undefined
  }
  return undefined
}
const embedded = (font: PDFDict): boolean => {
  if (nameOf(font.lookup(name('Subtype'))) === 'Type3') return true
  const descendants = font.lookup(name('DescendantFonts')), parts = descendants instanceof PDFArray ? descendants.asArray().map(v => font.context.lookup(v)).filter((v): v is PDFDict => v instanceof PDFDict) : [font]
  return parts.some(part => { const d = part.lookup(name('FontDescriptor')); return d instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some(k => d.has(name(k))) })
}

/**
 * Text fields a viewer draws anew from their value (NeedAppearances) with an embedded
 * form font. Which glyphs that look needs depends on the viewer's layout: emptying them
 * could blank the field, keeping all of them would keep orphaned outlines. Neither is
 * proven safe, so these fonts fail the run (fail closed).
 */
export function rebuiltFieldFonts(doc: PDFDocument): { font: PDFDict; pageIndex: number }[] {
  const form = doc.catalog.lookup(name('AcroForm'))
  if (!(form instanceof PDFDict) || form.lookup(name('NeedAppearances'))?.toString() !== 'true') return []
  const out: { font: PDFDict; pageIndex: number }[] = []
  doc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.lookup(name('Annots'))
    if (!(annots instanceof PDFArray)) return
    for (const ref of annots.asArray()) {
      const widget = doc.context.lookup(ref)
      if (!(widget instanceof PDFDict) || nameOf(widget.lookup(name('Subtype'))) !== 'Widget') continue
      if (!['Tx', 'Ch'].includes(nameOf(inherited(widget, 'FT')) ?? '')) continue
      const da = inherited(widget, 'DA') ?? form.lookup(name('DA')), text = da && 'decodeText' in da ? (da as { decodeText(): string }).decodeText() : ''
      const tf = [...text.matchAll(/\/([^\s/[\]()<>{}%]+)\s+[-+\d.]+\s+Tf/g)].at(-1)
      const resources = inherited(widget, 'DR') ?? form.lookup(name('DR')), fonts = resources instanceof PDFDict ? resources.lookup(name('Font')) : undefined
      const font = tf && fonts instanceof PDFDict ? fonts.lookup(PDFName.of(tf[1])) : undefined
      if (font instanceof PDFDict && embedded(font)) out.push({ font, pageIndex })
    }
  })
  return out
}
