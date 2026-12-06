/**
 * Font check: every character with a non-empty outline in an output font must be
 * shown somewhere in the file; ToUnicode, CharSet, CIDSet and Differences may
 * only name shown characters. Checked here: TrueType outlines of CID fonts
 * (CIDFontType2), Type3 procedures and all the side tables. Outlines of simple
 * TrueType, Type1 and CFF programs are reported as `font-unchecked` (T26.2b).
 */
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFString, type PDFDocument } from 'pdf-lib'
import { contentTokens } from '../sourceText/contentTokens'
import { readCMapStream, descriptorOf, fontLabel, nameOf, simpleEncoding, type FontRegistry } from './fonts'
import { decodeStream, latin1, VerifyError } from './streams'
import type { FontProblem, UncheckedFontFormat, VerifyFinding } from './types'

const name = (key: string) => PDFName.of(key)
const FONT_SUBTYPES = new Set(['Type0', 'Type1', 'MMType1', 'TrueType', 'Type3'])

interface Sfnt { tables: Map<string, Uint8Array> }
function sfnt(bytes: Uint8Array): Sfnt {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 12) throw new VerifyError('Schriftprogramm ist zu kurz.')
  const version = view.getUint32(0)
  if (![0x00010000, 0x74727565, 0x4f54544f].includes(version)) throw new VerifyError('Schriftprogramm ist kein TrueType/OpenType.')
  const count = view.getUint16(4), tables = new Map<string, Uint8Array>()
  if (12 + count * 16 > bytes.length) throw new VerifyError('Schriftprogramm ist beschädigt.')
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16, tag = String.fromCharCode(...bytes.subarray(at, at + 4)), offset = view.getUint32(at + 8), length = view.getUint32(at + 12)
    if (offset + length > bytes.length) throw new VerifyError(`Tabelle ${tag} reicht über das Schriftprogramm hinaus.`)
    tables.set(tag, bytes.subarray(offset, offset + length))
  }
  return { tables }
}
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
/** TrueType glyphs: which have an outline, and which glyphs each composite uses. */
function trueTypeGlyphs(font: Sfnt) {
  const head = font.tables.get('head'), maxp = font.tables.get('maxp'), loca = font.tables.get('loca'), glyf = font.tables.get('glyf')
  if (!head || !maxp || !loca || !glyf || head.length < 54 || maxp.length < 6) throw new VerifyError('TrueType-Schrift ohne glyf/loca.')
  const long = dv(head).getInt16(50) === 1, count = dv(maxp).getUint16(4), l = dv(loca)
  if (loca.length < (count + 1) * (long ? 4 : 2)) throw new VerifyError('TrueType-Schrift: loca ist zu kurz.')
  const offset = (g: number) => long ? l.getUint32(g * 4) : l.getUint16(g * 2) * 2
  const outline = new Set<number>(), parts = new Map<number, number[]>(), g = dv(glyf)
  for (let gid = 0; gid < count; gid++) {
    const start = offset(gid), end = offset(gid + 1)
    if (end < start || end > glyf.length) throw new VerifyError('TrueType-Schrift: loca zeigt aus glyf hinaus.')
    if (end - start < 10) continue
    const contours = g.getInt16(start)
    if (contours === 0) continue
    outline.add(gid)
    if (contours > 0) continue
    const used: number[] = []
    let at = start + 10, flags: number
    do {
      if (at + 4 > end) throw new VerifyError('TrueType-Schrift: zusammengesetzte Glyphe ist beschädigt.')
      flags = g.getUint16(at); used.push(g.getUint16(at + 2)); at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0)
    } while (flags & 0x20)
    parts.set(gid, used)
  }
  return { count, outline, parts }
}
const hasTable = (bytes: Uint8Array, tag: string) => { try { return sfnt(bytes).tables.has(tag) } catch { return false } }

export function checkFonts(doc: PDFDocument, registry: FontRegistry, usage: ReadonlyMap<PDFDict, ReadonlySet<number>>): VerifyFinding[] {
  const findings: VerifyFinding[] = []
  const fonts = new Set<PDFDict>(usage.keys()), claimed = new Set<PDFDict>()
  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFDict && FONT_SUBTYPES.has(nameOf(object.lookup(name('Subtype'))) ?? '') && (nameOf(object.lookup(name('Type'))) === 'Font' || object.has(name('BaseFont')) || object.has(name('CharProcs')))) fonts.add(object)
  for (const dict of fonts) {
    const label = fontLabel(dict), used = usage.get(dict) ?? new Set<number>()
    const problem = (kind: FontProblem, missing: (string | number)[], detail?: string) => { if (missing.length) findings.push({ kind: 'font', font: label, problem: kind, glyph: missing[0], count: missing.length, ...(detail ? { detail } : {}) }) }
    const unchecked = (format: UncheckedFontFormat) => findings.push({ kind: 'font-unchecked', font: label, format, ticket: 'T26.2b' })
    try {
      const subtype = nameOf(dict.lookup(name('Subtype')))
      const toUnicode = readCMapStream(dict.lookup(name('ToUnicode')))
      if (toUnicode) problem('to-unicode', [...toUnicode.unicode.keys()].filter(code => !used.has(code)))
      if (subtype === 'Type0') {
        const kids = dict.lookup(name('DescendantFonts')), kid = kids instanceof PDFArray ? dict.context.lookup(kids.get(0)) : undefined
        if (!(kid instanceof PDFDict)) throw new VerifyError('Type0-Schrift ohne Nachfolge-Schrift.')
        claimed.add(kid)
        const info = registry.get(dict)
        if (info.problem) throw new VerifyError(info.problem)
        const cids = new Set([...used].map(code => info.cid(code)))
        const descriptor = descriptorOf(kid)
        if (descriptor) claimed.add(descriptor)
        const cidSet = descriptor?.lookup(name('CIDSet'))
        if (cidSet instanceof PDFRawStream) {
          const bits = decodeStream(cidSet, 1 << 20).bytes, extra: number[] = []
          for (let cid = 1; cid < bits.length * 8; cid++) if (bits[cid >> 3] & (0x80 >> (cid & 7)) && !cids.has(cid)) extra.push(cid)
          problem('cidset', extra)
        }
        const file2 = descriptor?.lookup(name('FontFile2')), file3 = descriptor?.lookup(name('FontFile3'))
        if (file2 instanceof PDFRawStream) {
          const glyphs = trueTypeGlyphs(sfnt(decodeStream(file2).bytes)), map = kid.lookup(name('CIDToGIDMap'))
          let gid = (cid: number) => cid
          if (map instanceof PDFRawStream) { const table = decodeStream(map, 1 << 20).bytes; gid = cid => 2 * cid + 1 < table.length ? (table[2 * cid] << 8) | table[2 * cid + 1] : 0 }
          else if (map !== undefined && nameOf(map) !== 'Identity') throw new VerifyError('Ungültige CIDToGIDMap.')
          const reached = new Set<number>(), queue = [...cids].map(gid)
          while (queue.length) { const g = queue.pop()!; if (reached.has(g)) continue; reached.add(g); queue.push(...(glyphs.parts.get(g) ?? [])) }
          problem('outline', [...glyphs.outline].filter(g => g > 0 && !reached.has(g)))
        } else if (file3 instanceof PDFRawStream) {
          const kind = nameOf(file3.dict.lookup(name('Subtype')))
          if (kind === 'OpenType' && hasTable(decodeStream(file3).bytes, 'CFF2')) problem('unsupported', ['CFF2'])
          else unchecked(kind === 'OpenType' ? 'OpenType' : 'CIDFontType0C')
        } else if (descriptor?.has(name('FontFile'))) throw new VerifyError('CID-Schrift mit Type1-Programm.')
        continue
      }
      const encoding = simpleEncoding(dict)
      const usedNames = new Set([...used].map(code => encoding.names[code]).filter((n): n is string => !!n))
      problem('differences', [...encoding.differences].filter(([code, glyph]) => glyph !== '.notdef' && !used.has(code)).map(([, glyph]) => glyph))
      if (subtype === 'Type3') {
        const procs = dict.lookup(name('CharProcs'))
        if (!(procs instanceof PDFDict)) throw new VerifyError('Type3-Schrift ohne CharProcs.')
        const empty = (stream: PDFRawStream) => { try { return contentTokens(latin1(decodeStream(stream).bytes)).every(t => t.kind !== 'operator' || t.raw === 'd0' || t.raw === 'd1') } catch { return false } }
        problem('outline', procs.entries().filter(([key, value]) => { const stream = dict.context.lookup(value); return !(stream instanceof PDFRawStream && empty(stream)) && !usedNames.has(key.decodeText()) }).map(([key]) => key.decodeText()))
        continue
      }
      const descriptor = descriptorOf(dict)
      if (descriptor) claimed.add(descriptor)
      const charSet = descriptor?.lookup(name('CharSet'))
      if (charSet instanceof PDFString || (charSet && 'asBytes' in charSet)) {
        const names = latin1((charSet as PDFString).asBytes()).split('/').map(s => s.trim()).filter(Boolean)
        if ([...used].some(code => !encoding.names[code])) unchecked('CharSet')
        else problem('charset', names.filter(n => n !== '.notdef' && !usedNames.has(n)))
      }
      const file = descriptor?.lookup(name('FontFile')), file2 = descriptor?.lookup(name('FontFile2')), file3 = descriptor?.lookup(name('FontFile3'))
      if (file2 instanceof PDFRawStream) { trueTypeGlyphs(sfnt(decodeStream(file2).bytes)); unchecked('TrueType') }
      else if (file instanceof PDFRawStream) {
        const head = latin1(decodeStream(file).bytes.subarray(0, 32))
        if (!/^%!(PS-AdobeFont|FontType1)/.test(head)) throw new VerifyError('Type1-Programm ist beschädigt.')
        unchecked('Type1')
      } else if (file3 instanceof PDFRawStream) {
        const kind = nameOf(file3.dict.lookup(name('Subtype'))), bytes = decodeStream(file3).bytes
        if (kind === 'OpenType') { if (hasTable(bytes, 'CFF2')) problem('unsupported', ['CFF2']); else { sfnt(bytes); unchecked('OpenType') } }
        else if (kind === 'Type1C' && bytes[0] === 1) unchecked('CFF')
        else throw new VerifyError('CFF-Programm ist beschädigt oder unbekannt.')
      }
    } catch (error) {
      findings.push({ kind: 'font', font: label, problem: 'unreadable', detail: error instanceof Error ? error.message : String(error) })
    }
  }
  // A font program no font of the file claims would keep every outline unused.
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || nameOf(object.lookup(name('Type'))) !== 'FontDescriptor' || claimed.has(object)) continue
    if (['FontFile', 'FontFile2', 'FontFile3'].some(key => object.has(name(key)))) findings.push({ kind: 'font', font: nameOf(object.lookup(name('FontName'))) ?? 'Schriftprogramm', problem: 'outline', detail: 'Schriftprogramm ohne benutzte Schrift' })
  }
  return findings
}
