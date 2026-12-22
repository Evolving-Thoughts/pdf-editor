/**
 * Cleaning fonts across the whole file (T26.2b, Teil A step 5). Runs on the finished
 * output: after the remover and after every page that fell back to an image, so
 * it needs no areas. Rule: a font keeps only characters the file shows. Every
 * other glyph loses its outline (TrueType glyf/loca, CFF charstring, Type1
 * CharStrings entry, Type3 CharProc), its name and code inside the program, and
 * its entries in ToUnicode, CharSet, CIDSet, Differences and CIDToGIDMap, and its
 * width (/Widths → MissingWidth or 0, /W and /W2 entries, hmtx advance → 0).
 * A font that cannot be cleaned fails the whole run (`FontCleanError`, no partial
 * result). Framework- and DOM-free, runs in the export worker.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString, type PDFContext, type PDFObject } from 'pdf-lib'
import { readCMap, writeToUnicode, type CleanerCMap } from './fontCleanCMap'
import { cffBuiltinGlyph, cffGlyphOf, cleanCffProgram, readCff, type Cff } from './fontCleanCff'
import { cleanSfntProgram, glyphCount, postNames, readCmap, readSfnt, simpleGlyphIds } from './fontCleanSfnt'
import { cleanType1Program, readType1, type1Encoding, type Type1, type Type1Lengths } from './fontCleanType1'
import { broken, FontProgramError, unsupported, type FontCleanReason } from './fontCleanTypes'
import { collectUsage, encodingNames, rebuiltFieldFonts, streamData, type FontUse } from './fontCleanUsage'
import { dropUnreachable } from './remove'
import { bytesOf, latin1 } from './removeStreams'
import { MessageError, msg, say } from '../../i18n'
import { nameOf } from '../sourceText/bytes'

export type { FontCleanReason } from './fontCleanTypes'
export interface FontCleanFailure { font: string; reason: FontCleanReason; pageIndices: number[]; detail: string }
/** Nothing was applied: these fonts cannot be cleaned (the dialog names font and pages). */
export class FontCleanError extends MessageError {
  readonly failures: FontCleanFailure[]
  constructor(failures: FontCleanFailure[]) {
    super(msg('redaction.font.cannotClean', failures.map(f => f.font)))
    this.failures = failures
  }
}
type CleanedFontFormat = 'TrueType' | 'OpenType' | 'CFF' | 'CIDFontType0C' | 'Type1' | 'Type3' | 'none'
interface CleanedFont { font: string; format: CleanedFontFormat; emptied: number }
interface FontCleanResult { bytes: Uint8Array; fonts: CleanedFont[] }

const name = (key: string) => PDFName.of(key)
const FONT_SUBTYPES = new Set(['Type0', 'Type1', 'MMType1', 'TrueType', 'Type3'])
const PROGRAM_KEYS = ['FontFile', 'FontFile2', 'FontFile3']
/** The label of a font without a name of its own; the dialog says it in the chosen language. */
export const UNNAMED_FONT = 'Schrift'
const fontLabel = (dict: PDFDict) => nameOf(dict.lookup(name('BaseFont'))) ?? nameOf(dict.lookup(name('Name'))) ?? nameOf(dict.lookup(name('Subtype'))) ?? UNNAMED_FONT
const descriptorOf = (dict: PDFDict) => { const d = dict.lookup(name('FontDescriptor')); return d instanceof PDFDict ? d : undefined }
const add = <K, V>(map: Map<K, Set<V>>, key: K, values: Iterable<V>) => { let set = map.get(key); if (!set) map.set(key, set = new Set()); for (const v of values) set.add(v) }

type ProgramKind = 'sfnt' | 'cff' | 'type1'
interface Program { kind: ProgramKind; stream: PDFRawStream; holder: PDFDict; key: string; bytes: Uint8Array; gids: Set<number>; names: Set<string>; shown: Set<number>; fonts: PDFDict[]; lengths?: Type1Lengths; emptied?: number }

class Plan {
  programs = new Map<PDFRawStream, Program>()
  toUnicode = new Map<PDFRawStream, { codes: Set<number>; cmap: CleanerCMap }>()
  encodings = new Map<PDFDict, Set<number>>()
  charSets = new Map<PDFDict, Set<string>>()
  cidSets = new Map<PDFDict, Set<number>>()
  /** Simple fonts with /Widths → shown codes; CID fonts → shown CIDs (for /W, /W2 and a CIDToGIDMap stream). */
  widths = new Map<PDFDict, Set<number>>()
  cidMetrics = new Map<PDFDict, Set<number>>()
  charProcs = new Map<PDFDict, Set<string>>()
  descriptors = new Set<PDFDict>()
  formats = new Map<PDFDict, CleanedFontFormat>()
  type3Emptied = new Map<PDFDict, number>()
  private parsed = new Map<PDFRawStream, unknown>()

  program(font: PDFDict, holder: PDFDict, key: string, kind: ProgramKind): Program {
    const stream = holder.lookup(name(key))
    if (!(stream instanceof PDFRawStream)) return broken(msg('redaction.program.notDataStream'))
    let p = this.programs.get(stream)
    if (!p) {
      const n = (k: string) => { const v = stream.dict.lookup(name(k)); return v && 'asNumber' in v ? (v as unknown as { asNumber(): number }).asNumber() : undefined }
      this.programs.set(stream, p = { kind, stream, holder, key, bytes: streamData(stream), gids: new Set(), names: new Set(), shown: new Set(), fonts: [], lengths: kind === 'type1' ? { length1: n('Length1') ?? 0, length2: n('Length2') ?? 0, length3: n('Length3') ?? 0 } : undefined })
    }
    if (p.kind !== kind) unsupported(msg('redaction.program.usedDifferently'))
    p.fonts.push(font)
    return p
  }
  parse<T>(p: Program, read: (bytes: Uint8Array) => T): T {
    if (!this.parsed.has(p.stream)) this.parsed.set(p.stream, read(p.bytes))
    return this.parsed.get(p.stream) as T
  }
}

/** Code → CID for a Type0 font (Identity or an embedded CMap). */
function cidMapper(font: PDFDict): (code: number) => number {
  const encoding = font.lookup(name('Encoding'))
  if (!(encoding instanceof PDFRawStream)) return code => code
  const cmap = readCMap(latin1(streamData(encoding, 4 << 20)))
  if (cmap.identity && !cmap.cids.length) return code => code
  return code => { for (const r of cmap.cids) if (code >= r.low && code <= r.high) return r.cid + code - r.low; return 0 }
}
function cidToGid(kid: PDFDict): (cid: number) => number {
  const map = kid.lookup(name('CIDToGIDMap'))
  if (map === undefined || nameOf(map) === 'Identity') return cid => cid
  if (!(map instanceof PDFRawStream)) return broken(msg('redaction.font.invalidCidtogidmap'))
  const table = streamData(map, 1 << 20)
  return cid => 2 * cid + 1 < table.length ? (table[2 * cid] << 8) | table[2 * cid + 1] : 0
}

function planFont(plan: Plan, font: PDFDict, use: FontUse) {
  const subtype = nameOf(font.lookup(name('Subtype'))), codes = [...use.codes]
  const toUnicode = font.lookup(name('ToUnicode'))
  if (toUnicode instanceof PDFRawStream) {
    let entry = plan.toUnicode.get(toUnicode)
    if (!entry) plan.toUnicode.set(toUnicode, entry = { codes: new Set(), cmap: readCMap(latin1(streamData(toUnicode, 4 << 20))) })
    codes.forEach(c => entry!.codes.add(c))
  } else if (toUnicode !== undefined && nameOf(toUnicode) !== 'Identity-H') broken(msg('redaction.font.tounicodeNotDataStream'))

  if (subtype === 'Type0') {
    const kids = font.lookup(name('DescendantFonts')), kid = kids instanceof PDFArray ? font.context.lookup(kids.get(0)) : undefined
    if (!(kid instanceof PDFDict)) return broken(msg('redaction.font.type0FontWithoutDescendantFont'))
    const cid = cidMapper(font), cids = codes.map(cid), descriptor = descriptorOf(kid)
    plan.formats.set(font, 'none')
    add(plan.cidMetrics, kid, cids)
    if (!descriptor) return
    plan.descriptors.add(descriptor)
    if (descriptor.lookup(name('CIDSet')) instanceof PDFRawStream) add(plan.cidSets, descriptor, cids)
    if (descriptor.has(name('FontFile'))) unsupported(msg('redaction.font.cidFontWithType1Program'))
    const file3 = descriptor.lookup(name('FontFile3')), kind3 = file3 instanceof PDFRawStream ? nameOf(file3.dict.lookup(name('Subtype'))) : undefined
    if (descriptor.has(name('FontFile2')) || kind3 === 'OpenType') {
      const p = plan.program(font, descriptor, descriptor.has(name('FontFile2')) ? 'FontFile2' : 'FontFile3', 'sfnt'), sfnt = plan.parse(p, readSfnt)
      if (sfnt.tables.has('CFF2')) unsupported(msg('redaction.font.opentypeFontsWithCff2NotSupported'))
      const cff = sfnt.tables.get('CFF ')
      cids.forEach(c => p.shown.add(c))
      if (cff) { const inner = readCff(cff); cids.forEach(c => { const g = inner.cid ? cffGlyphOf(inner, c) : c; if (g !== undefined) p.gids.add(g) }) }
      else { const gid = cidToGid(kid); cids.forEach(c => p.gids.add(gid(c))) }
      plan.formats.set(font, descriptor.has(name('FontFile2')) ? 'TrueType' : 'OpenType')
    } else if (kind3 === 'CIDFontType0C') {
      const p = plan.program(font, descriptor, 'FontFile3', 'cff'), cff = plan.parse(p, readCff)
      cids.forEach(c => { const g = cff.cid ? cffGlyphOf(cff, c) : c; if (g !== undefined) p.gids.add(g); p.shown.add(c) })
      plan.formats.set(font, 'CIDFontType0C')
    } else if (file3 !== undefined) unsupported(msg('redaction.font.unknownFontProgram'))
    return
  }

  if (font.lookup(name('Widths')) !== undefined) add(plan.widths, font, codes)
  const { names } = encodingNames(font), usedNames = new Set(codes.map(c => names[c]).filter((n): n is string => !!n))
  const encoding = font.lookup(name('Encoding'))
  if (encoding instanceof PDFDict && encoding.lookup(name('Differences')) instanceof PDFArray) add(plan.encodings, encoding, codes)
  if (subtype === 'Type3') {
    const procs = font.lookup(name('CharProcs'))
    if (!(procs instanceof PDFDict)) return broken(msg('redaction.font.type3FontWithoutCharprocs'))
    add(plan.charProcs, procs, usedNames)
    plan.formats.set(font, 'Type3')
    return
  }
  const descriptor = descriptorOf(font)
  plan.formats.set(font, 'none')
  if (!descriptor) return
  plan.descriptors.add(descriptor)
  const charSet = descriptor.lookup(name('CharSet'))
  if (charSet instanceof PDFString || charSet instanceof PDFHexString) add(plan.charSets, descriptor, usedNames)
  const file3 = descriptor.lookup(name('FontFile3')), kind3 = file3 instanceof PDFRawStream ? nameOf(file3.dict.lookup(name('Subtype'))) : undefined
  if (descriptor.has(name('FontFile'))) {
    const p = plan.program(font, descriptor, 'FontFile', 'type1'), t1 = plan.parse<Type1>(p, b => readType1(b, p.lengths))
    const builtin = type1Encoding(t1)
    for (const code of codes) for (const n of [names[code], builtin.get(code)]) if (n) p.names.add(n)
    plan.formats.set(font, 'Type1')
  } else if (descriptor.has(name('FontFile2')) || kind3 === 'OpenType') {
    const p = plan.program(font, descriptor, descriptor.has(name('FontFile2')) ? 'FontFile2' : 'FontFile3', 'sfnt'), sfnt = plan.parse(p, readSfnt)
    if (sfnt.tables.has('CFF2')) unsupported(msg('redaction.font.opentypeFontsWithCff2NotSupported'))
    const cmaps = readCmap(sfnt), post = postNames(sfnt), cffTable = sfnt.tables.get('CFF ')
    const cff = cffTable ? readCff(cffTable) : undefined, count = cff ? cff.charstrings.length : glyphCount(sfnt)
    for (const code of codes) {
      simpleGlyphIds(cmaps, post, code, names[code], count).forEach(g => p.gids.add(g))
      if (cff) cffGlyphs(cff, code, names[code]).forEach(g => p.gids.add(g))
      p.shown.add(code)
    }
    plan.formats.set(font, descriptor.has(name('FontFile2')) ? 'TrueType' : 'OpenType')
  } else if (kind3 === 'Type1C') {
    const p = plan.program(font, descriptor, 'FontFile3', 'cff'), cff = plan.parse(p, readCff)
    for (const code of codes) { cffGlyphs(cff, code, names[code]).forEach(g => p.gids.add(g)); p.shown.add(code) }
    plan.formats.set(font, 'CFF')
  } else if (file3 !== undefined) unsupported(msg('redaction.font.unknownFontProgram'))
}
/** Glyphs a simple CFF font may draw for a code: through the PDF's glyph name and through the font's own encoding. */
function cffGlyphs(cff: Cff, code: number, glyph: string | undefined): number[] {
  if (cff.cid) unsupported(msg('redaction.font.simpleFontUsesCidKeyedCff'))
  return [glyph ? cffGlyphOf(cff, glyph) : undefined, cffBuiltinGlyph(cff, code)].filter((g): g is number => g !== undefined && g > 0)
}

/** Replaces a stream object everywhere it is referenced (or in its holder when it is direct). */
function replaceStream(doc: PDFDocument, old: PDFRawStream, holder: PDFDict, key: string, bytes: Uint8Array, extra: Record<string, number> = {}) {
  const fresh = doc.context.flateStream(bytes)
  for (const [k, v] of old.dict.entries()) if (!['Length', 'Filter', 'DecodeParms', 'Length1', 'Length2', 'Length3', 'DL'].includes(k.decodeText())) fresh.dict.set(k, v)
  for (const [k, v] of Object.entries(extra)) fresh.dict.set(name(k), doc.context.obj(v))
  const ref = doc.context.getObjectRef(old)
  if (ref) doc.context.assign(ref, fresh); else holder.set(name(key), fresh)
}

const numberOf = (context: PDFContext, v: PDFObject | undefined) => { const o = v && context.lookup(v); return o instanceof PDFNumber ? o.asNumber() : undefined }
/** /Widths: codes nobody shows get MissingWidth (0 without it). */
function writeWidths(font: PDFDict, codes: ReadonlySet<number>) {
  const widths = font.lookup(name('Widths'))
  if (!(widths instanceof PDFArray)) return broken(msg('redaction.font.widthsNotArray'))
  const first = numberOf(font.context, font.get(name('FirstChar'))) ?? 0, missing = numberOf(font.context, descriptorOf(font)?.get(name('MissingWidth'))) ?? 0
  font.set(name('Widths'), font.context.obj(widths.asArray().map((w, i) => codes.has(first + i) ? font.context.lookup(w) ?? w : missing)))
}
/** Metrics per CID of /W (one number) or /W2 (three): `c [m…]` and `cfirst clast m`. */
function readCidMetrics(context: PDFContext, array: PDFArray, stride: number): Map<number, number[]> {
  const items = array.asArray().map(v => context.lookup(v) ?? v), out = new Map<number, number[]>()
  const num = (v: PDFObject | undefined) => { const n = numberOf(context, v); return n === undefined ? broken(msg('redaction.font.invalidWidthsCidFont')) : n }
  for (let i = 0; i < items.length;) {
    const first = num(items[i]), next = items[i + 1]
    if (next instanceof PDFArray) {
      const values = next.asArray().map(num)
      if (values.length % stride) broken(msg('redaction.font.invalidWidthsCidFont'))
      for (let k = 0; k < values.length / stride; k++) out.set(first + k, values.slice(k * stride, k * stride + stride))
      i += 2
    } else {
      const last = num(next), values = items.slice(i + 2, i + 2 + stride).map(num)
      if (last - first > 0xffff || values.length !== stride) broken(msg('redaction.font.invalidWidthsCidFont'))
      for (let c = first; c <= last; c++) out.set(c, values)
      i += 2 + stride
    }
  }
  return out
}
/** /W and /W2 list only shown CIDs and CID 0 (.notdef); a CIDToGIDMap stream maps every other CID to glyph 0. */
function writeCidMetrics(kid: PDFDict, shown: ReadonlySet<number>) {
  const cids = new Set([0, ...shown])
  for (const [key, stride] of [['W', 1], ['W2', 3]] as const) {
    const array = kid.lookup(name(key))
    if (array === undefined) continue
    if (!(array instanceof PDFArray)) return broken(msg('redaction.font.keyNotArray', key))
    const all = readCidMetrics(kid.context, array, stride), kept = [...cids].filter(c => all.has(c)).sort((a, b) => a - b), out: (number | number[])[] = []
    for (const c of kept) {
      const last = out.length ? out[out.length - 2] as number + (out[out.length - 1] as number[]).length / stride : undefined
      if (c === last) (out[out.length - 1] as number[]).push(...all.get(c)!)
      else out.push(c, [...all.get(c)!])
    }
    if (out.length) kid.set(name(key), kid.context.obj(out)); else kid.delete(name(key))
  }
  const map = kid.lookup(name('CIDToGIDMap'))
  if (map instanceof PDFRawStream) {
    const table = Uint8Array.from(streamData(map, 1 << 20))
    for (let cid = 0; 2 * cid + 1 < table.length; cid++) if (!cids.has(cid)) table[2 * cid] = table[2 * cid + 1] = 0
    kid.set(name('CIDToGIDMap'), kid.context.register(kid.context.flateStream(table)))
  }
}

function writePlan(doc: PDFDocument, plan: Plan) {
  for (const p of plan.programs.values()) {
    if (p.kind === 'type1') {
      const out = cleanType1Program(p.bytes, p.lengths ?? {}, p.names)
      replaceStream(doc, p.stream, p.holder, p.key, out.bytes, { Length1: out.length1, Length2: out.length2, Length3: out.length3 })
      p.emptied = out.removed.length
    } else {
      const out = p.kind === 'cff' ? cleanCffProgram(p.bytes, p.gids, p.shown) : cleanSfntProgram(p.bytes, p.gids, p.shown)
      replaceStream(doc, p.stream, p.holder, p.key, out.bytes)
      p.emptied = out.emptied.length
    }
  }
  for (const [stream, { codes, cmap }] of plan.toUnicode) {
    const kept = new Map([...cmap.unicode].filter(([code]) => codes.has(code)))
    const ref = doc.context.getObjectRef(stream), fresh = doc.context.flateStream(bytesOf(writeToUnicode(kept, code => cmap.codeBytes.get(code) ?? 1, cmap.codespace)))
    if (!ref) unsupported(msg('redaction.font.tounicodeNotObjectOwn'))
    doc.context.assign(ref!, fresh)
  }
  for (const [encoding, codes] of plan.encodings) {
    const diffs = encoding.lookup(name('Differences'), PDFArray), items: PDFObject[] = []
    let code = 0
    for (const item of diffs.asArray().map(v => doc.context.lookup(v) ?? v)) {
      if (item instanceof PDFName) { items.push(codes.has(code) ? item : name('.notdef')); code++ }
      else { items.push(item); code = Number(item.toString()) }
    }
    encoding.set(name('Differences'), doc.context.obj(items))
  }
  for (const [descriptor, names] of plan.charSets) {
    const value = descriptor.lookup(name('CharSet')) as PDFString | PDFHexString
    const kept = value.decodeText().split('/').map(s => s.trim()).filter(n => n && (n === '.notdef' || names.has(n)))
    descriptor.set(name('CharSet'), PDFString.of(kept.map(n => `/${n}`).join('')))
  }
  for (const [descriptor, cids] of plan.cidSets) {
    const old = descriptor.lookup(name('CIDSet')) as PDFRawStream, length = Math.max(streamData(old, 1 << 20).length, (Math.max(0, ...cids) >> 3) + 1)
    const bits = new Uint8Array(length)
    for (const cid of [0, ...cids]) bits[cid >> 3] |= 0x80 >> (cid & 7)
    replaceStream(doc, old, descriptor, 'CIDSet', bits)
  }
  for (const [font, codes] of plan.widths) writeWidths(font, codes)
  for (const [kid, cids] of plan.cidMetrics) writeCidMetrics(kid, cids)
  for (const [procs, names] of plan.charProcs) {
    let removed = 0
    for (const key of procs.keys()) if (!names.has(key.decodeText())) { procs.delete(key); removed++ }
    for (const [font, format] of plan.formats) if (format === 'Type3' && font.lookup(name('CharProcs')) === procs) plan.type3Emptied.set(font, removed)
  }
  // A font program that no font of the file claims is never drawn: it goes.
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && nameOf(object.lookup(name('Type'))) === 'FontDescriptor' && !plan.descriptors.has(object)) for (const key of PROGRAM_KEYS) object.delete(name(key))
  }
}

/**
 * Gives every font its own copy of what speaks about its characters. Subsets of one form often share
 * a descendant font (its /W and CIDSet), a ToUnicode or an Encoding while each shows other characters;
 * cleaned together, each would keep naming the characters of the others. The font program stays shared:
 * it keeps the characters of all.
 */
function separateShared(doc: PDFDocument, fonts: Iterable<PDFDict>) {
  const claimed = new Set<PDFObject>()
  const own = (value: PDFObject | undefined, replace: (ref: PDFObject) => void): PDFDict | undefined => {
    if (!(value instanceof PDFDict || value instanceof PDFRawStream)) return undefined
    let object = value
    if (claimed.has(object)) { object = object.clone(doc.context); replace(doc.context.register(object)) }
    claimed.add(object)
    return object instanceof PDFDict ? object : undefined
  }
  const ownEntry = (holder: PDFDict, key: string) => own(holder.lookup(name(key)), ref => holder.set(name(key), ref))
  for (const font of fonts) {
    if (font.lookup(name('ToUnicode')) instanceof PDFRawStream) ownEntry(font, 'ToUnicode')
    const encoding = font.lookup(name('Encoding'))
    if (encoding instanceof PDFDict && encoding.has(name('Differences'))) ownEntry(font, 'Encoding')
    const kids = font.lookup(name('DescendantFonts'))
    const kid = kids instanceof PDFArray ? own(kids.lookup(0), ref => font.set(name('DescendantFonts'), doc.context.obj([ref]))) : undefined
    const descriptor = kid && ownEntry(kid, 'FontDescriptor')
    if (descriptor) ownEntry(descriptor, 'CIDSet')
  }
}

/** Pages whose resources (forms included) list the font: named when the font no longer draws anything. */
function listedOn(doc: PDFDocument): Map<PDFDict, Set<number>> {
  const out = new Map<PDFDict, Set<number>>()
  const visit = (resources: PDFObject | undefined, pageIndex: number, seen: Set<PDFDict>) => {
    const dict = resources instanceof PDFDict ? resources : undefined
    if (!dict || seen.has(dict)) return
    seen.add(dict)
    const fonts = dict.lookup(name('Font'))
    if (fonts instanceof PDFDict) for (const [, ref] of fonts.entries()) {
      const font = doc.context.lookup(ref)
      if (!(font instanceof PDFDict)) continue
      add(out, font, [pageIndex])
      const descendants = font.lookup(name('DescendantFonts'))
      if (descendants instanceof PDFArray) for (const d of descendants.asArray()) { const child = doc.context.lookup(d); if (child instanceof PDFDict) add(out, child, [pageIndex]) }
      const own = font.lookup(name('Resources'))
      visit(own, pageIndex, seen)
    }
    const xobjects = dict.lookup(name('XObject'))
    if (xobjects instanceof PDFDict) for (const [, ref] of xobjects.entries()) {
      const form = doc.context.lookup(ref)
      if (form instanceof PDFRawStream) visit(form.dict.lookup(name('Resources')), pageIndex, seen)
    }
  }
  doc.getPages().forEach((page, index) => visit(page.node.Resources(), index, new Set()))
  return out
}

export async function cleanFonts(bytes: Uint8Array): Promise<FontCleanResult> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  if (doc.isEncrypted) throw new MessageError(msg('redaction.file.encryptedFilesUnlockedBeforeRedacting'))
  dropUnreachable(doc)
  let uses: Map<PDFDict, FontUse>
  try { uses = collectUsage(doc) } catch (error) {
    if (error instanceof FontProgramError) throw new FontCleanError([{ font: 'Inhalt', reason: 'usage', pageIndices: error.pageIndex === undefined ? [] : [error.pageIndex], detail: error.message }])
    throw error
  }
  const rebuilt = new Map<PDFDict, Set<number>>()
  for (const { font, pageIndex } of rebuiltFieldFonts(doc)) add(rebuilt, font, [pageIndex])
  if (rebuilt.size) throw new FontCleanError([...rebuilt].map(([font, pages]) => ({ font: fontLabel(font), reason: 'usage' as const, pageIndices: [...pages].sort((a, b) => a - b), detail: say(msg('redaction.annotation.formFieldRedrawnFromValue'), 'de') })))
  const fonts = new Set(uses.keys())
  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFDict && FONT_SUBTYPES.has(nameOf(object.lookup(name('Subtype'))) ?? '') && (nameOf(object.lookup(name('Type'))) === 'Font' || object.has(name('BaseFont')) || object.has(name('CharProcs')))) fonts.add(object)
  separateShared(doc, fonts)
  const plan = new Plan(), failures: FontCleanFailure[] = [], empty: FontUse = { codes: new Set(), pages: new Set() }
  const listed = listedOn(doc)
  const pagesOf = (font: PDFDict) => [...((uses.get(font)?.pages.size ? uses.get(font)!.pages : listed.get(font)) ?? empty.pages)].sort((a, b) => a - b)
  const fail = (font: PDFDict, error: unknown) => failures.push({ font: fontLabel(font), reason: error instanceof FontProgramError ? error.reason : 'unreadable', pageIndices: pagesOf(font), detail: error instanceof Error ? error.message : String(error) })
  for (const font of fonts) {
    try { planFont(plan, font, uses.get(font) ?? empty) } catch (error) { fail(font, error) }
  }
  if (!failures.length) {
    try { writePlan(doc, plan) } catch (error) {
      const culprit = [...plan.programs.values()].find(p => p.emptied === undefined)
      for (const font of culprit?.fonts ?? [...fonts].slice(0, 1)) fail(font, error)
    }
  }
  if (failures.length) throw new FontCleanError(failures.sort((a, b) => a.font.localeCompare(b.font)))
  dropUnreachable(doc)
  const programOf = (font: PDFDict) => [...plan.programs.values()].find(p => p.fonts.includes(font))
  const report = [...plan.formats].map(([font, format]) => ({ font: fontLabel(font), format, emptied: format === 'Type3' ? plan.type3Emptied.get(font) ?? 0 : programOf(font)?.emptied ?? 0 }))
  return { bytes: new Uint8Array(await doc.save({ useObjectStreams: false, updateFieldAppearances: false })), fonts: report }
}
