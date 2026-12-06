/**
 * Font check: a font may keep only the characters the file shows. A glyph no shown
 * code reaches must draw nothing (`outline`), carry no name (`glyph-name`), no code
 * of the program's own cmap or encoding (`cmap`, `encoding`), and no subroutine
 * only it used may keep content (`subr`); sfnt programs keep no other tables
 * (`table`). ToUnicode, CharSet, CIDSet and Differences may only name shown
 * characters. Covers TrueType (simple and CID), CFF (simple and CID), OpenType,
 * Type1 and Type3; anything else is a finding, never a silent pass.
 */
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFDocument } from 'pdf-lib'
import { contentTokens } from '../sourceText/contentTokens'
import { glyphNameUnicode, STANDARD_ENCODING } from '../sourceText/fontTables'
import { cffEncodedGlyph, cffGidOfName, cffGlyph, cffGlyphName, cmapPairs, emptySubr, postGlyphNames, readCffFont, readSfntTables, readType1Font, trueTypeGlyphs, type1Glyph, type CffFont, type SfntFont, type Type1Font } from './fontCheckPrograms'
import { descriptorOf, fontLabel, nameOf, readCMapStream, simpleEncoding, type FontRegistry } from './fonts'
import { decodeStream, latin1, VerifyError } from './streams'
import type { FontProblem, VerifyFinding } from './types'

const name = (key: string) => PDFName.of(key)
const FONT_SUBTYPES = new Set(['Type0', 'Type1', 'MMType1', 'TrueType', 'Type3'])
/** sfnt tables that hold nothing per glyph beyond what this check reads. */
const PLAIN_TABLES = new Set(['head', 'hhea', 'hmtx', 'maxp', 'loca', 'glyf', 'cmap', 'post', 'OS/2', 'name', 'cvt ', 'fpgm', 'prep', 'gasp', 'CFF '])

type Program =
  | { kind: 'sfnt'; sfnt: SfntFont; cff?: CffFont; gids: Set<number>; label: string }
  | { kind: 'cff'; cff: CffFont; gids: Set<number>; label: string }
  | { kind: 'type1'; font: Type1Font; names: Set<string>; label: string }
class Unsupported extends Error {}
type Problem = (kind: FontProblem, missing: (string | number)[], detail?: string) => void

function cffKept(cff: CffFont, gids: Iterable<number>) {
  const kept = new Set<number>(), queue = [0, ...gids]
  const subrs = cff.subrs.map(() => new Set<number>()), gsubrs = new Set<number>()
  while (queue.length) {
    const gid = queue.pop()!
    if (kept.has(gid) || gid < 0 || gid >= cff.charstrings.length) continue
    kept.add(gid)
    const glyph = cffGlyph(cff, gid)
    glyph.subrs.forEach(s => subrs[cff.fdOf(gid)]?.add(s)); glyph.gsubrs.forEach(s => gsubrs.add(s))
    if (glyph.seac) for (const code of glyph.seac) { const part = cffGidOfName(cff, STANDARD_ENCODING[code] ?? ''); if (part !== undefined) queue.push(part) }
  }
  return { kept, subrs, gsubrs }
}
function checkCff(cff: CffFont, gids: Iterable<number>, problem: Problem) {
  const { kept, subrs, gsubrs } = cffKept(cff, gids)
  const lost = cff.charstrings.map((_, gid) => gid).filter(gid => !kept.has(gid))
  problem('outline', lost.filter(gid => cffGlyph(cff, gid).draws))
  problem('subr', [...cff.subrs.flatMap((list, fd) => list.map((s, i) => !subrs[fd].has(i) && !emptySubr(s) ? `Subr ${i}` : '')), ...cff.gsubrs.map((s, i) => !gsubrs.has(i) && !emptySubr(s) ? `GSubr ${i}` : '')].filter(Boolean))
  if (cff.cid) return kept
  problem('glyph-name', lost.map(gid => cffGlyphName(cff, gid)).filter((n): n is string => !!n && n !== '.notdef'))
  const own = cff.ownEncoding
  if (own) problem('encoding', [...[...own.codes].filter(([gid, code]) => code !== 0 && !kept.has(gid)).map(([, code]) => code), ...own.supplements.filter(([, sid]) => !kept.has(cff.charset.indexOf(sid))).map(([code]) => code)])
  return kept
}
function checkSfnt(sfnt: SfntFont, cff: CffFont | undefined, gids: Iterable<number>, problem: Problem) {
  problem('table', [...sfnt.tables.keys()].filter(tag => !PLAIN_TABLES.has(tag)))
  let kept: Set<number>
  if (cff) kept = checkCff(cff, gids, problem)
  else {
    const glyphs = trueTypeGlyphs(sfnt)
    kept = new Set<number>()
    const queue = [0, ...gids]
    while (queue.length) { const g = queue.pop()!; if (kept.has(g)) continue; kept.add(g); queue.push(...(glyphs.parts.get(g) ?? [])) }
    problem('outline', [...glyphs.outline].filter(g => !kept.has(g)))
  }
  problem('cmap', cmapPairs(sfnt).flat().filter(([, gid]) => !kept.has(gid)).map(([code]) => code))
  const post = sfnt.tables.get('post')
  if (post && post.length >= 4 && new DataView(post.buffer, post.byteOffset, 4).getUint32(0) === 0x00020000)
    problem('glyph-name', postGlyphNames(sfnt).flatMap((n, gid) => n && n !== '.notdef' && !kept.has(gid) ? [n] : []))
}
function checkType1(font: Type1Font, names: Iterable<string>, problem: Problem) {
  const kept = new Set<string>(), subrs = new Set<number>(), queue = ['.notdef', ...names]
  while (queue.length) {
    const glyph = queue.pop()!
    if (kept.has(glyph) || !font.charStrings.has(glyph)) continue
    kept.add(glyph)
    const info = type1Glyph(font, glyph)
    info.subrs.forEach(s => subrs.add(s))
    if (info.seac) queue.push(...info.seac.filter(Boolean))
  }
  const lost = [...font.charStrings.keys()].filter(n => !kept.has(n))
  problem('outline', lost.filter(n => type1Glyph(font, n).draws))
  problem('glyph-name', lost.filter(n => n !== '.notdef'))
  problem('subr', font.subrs.flatMap((s, i) => !subrs.has(i) && !emptySubr(s) ? [`Subr ${i}`] : []))
  if (!font.standardEncoding) problem('encoding', [...font.encoding].filter(([, n]) => n !== '.notdef' && !kept.has(n)).map(([code]) => code))
  return kept
}
/** Glyphs a simple sfnt font may draw for a code: every cmap subtable (also the symbol ranges), the glyph name's Unicode, the post name, and the code itself without a cmap. */
function simpleSfntGlyphs(sfnt: SfntFont, cff: CffFont | undefined, code: number, glyph: string | undefined) {
  const maps = cmapPairs(sfnt).map(pairs => new Map(pairs)), out = new Set<number>()
  for (const map of maps) for (const c of [code, 0xf000 + code, 0xf100 + code, 0xf200 + code]) { const g = map.get(c); if (g) out.add(g) }
  const unicode = glyph ? glyphNameUnicode(glyph) : undefined
  if (unicode) for (const map of maps) { const g = map.get(unicode.codePointAt(0)!); if (g) out.add(g) }
  if (glyph) postGlyphNames(sfnt).forEach((n, gid) => { if (n === glyph && gid) out.add(gid) })
  if (cff) cffSimpleGlyphs(cff, code, glyph).forEach(g => out.add(g))
  else if (!maps.length) out.add(code)
  return out
}
function cffSimpleGlyphs(cff: CffFont, code: number, glyph: string | undefined) {
  if (cff.cid) throw new VerifyError('Eine einfache Schrift nutzt ein CID-CFF.')
  return [glyph ? cffGidOfName(cff, glyph) : undefined, cffEncodedGlyph(cff, code)].filter((g): g is number => g !== undefined && g > 0)
}

export function checkFonts(doc: PDFDocument, registry: FontRegistry, usage: ReadonlyMap<PDFDict, ReadonlySet<number>>): VerifyFinding[] {
  const findings: VerifyFinding[] = []
  const fonts = new Set<PDFDict>(usage.keys()), claimed = new Set<PDFDict>(), programs = new Map<PDFRawStream, Program>()
  const problemFor = (label: string): Problem => (kind, missing, detail) => { if (missing.length) findings.push({ kind: 'font', font: label, problem: kind, glyph: missing[0], count: missing.length, ...(detail ? { detail } : {}) }) }
  const unreadable = (label: string, error: unknown) => findings.push({ kind: 'font', font: label, problem: 'unreadable', detail: error instanceof Error ? error.message : String(error) })
  const program = <K extends Program['kind']>(stream: PDFRawStream, kind: K, label: string, read: (bytes: Uint8Array) => Program): Extract<Program, { kind: K }> => {
    let known = programs.get(stream)
    if (!known) programs.set(stream, known = read(decodeStream(stream).bytes))
    if (known.kind !== kind) throw new VerifyError(`Schriftprogramm von ${label} wird unterschiedlich genutzt.`)
    return known as Extract<Program, { kind: K }>
  }
  const sfntProgram = (stream: PDFRawStream, label: string) => program(stream, 'sfnt', label, bytes => {
    const sfnt = readSfntTables(bytes), cff = sfnt.tables.get('CFF ')
    if (sfnt.tables.has('CFF2')) throw new Unsupported('CFF2')
    return { kind: 'sfnt', sfnt, cff: cff ? readCffFont(cff) : undefined, gids: new Set(), label }
  })
  const cffProgram = (stream: PDFRawStream, label: string) => program(stream, 'cff', label, bytes => ({ kind: 'cff', cff: readCffFont(bytes), gids: new Set(), label }))
  const type1Program = (stream: PDFRawStream, label: string) => program(stream, 'type1', label, bytes => ({ kind: 'type1', font: readType1Font(bytes), names: new Set(), label }))

  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFDict && FONT_SUBTYPES.has(nameOf(object.lookup(name('Subtype'))) ?? '') && (nameOf(object.lookup(name('Type'))) === 'Font' || object.has(name('BaseFont')) || object.has(name('CharProcs')))) fonts.add(object)
  const charSets: { label: string; descriptor: PDFDict; names: Set<string>; program?: Program }[] = []
  for (const dict of fonts) {
    const label = fontLabel(dict), used = usage.get(dict) ?? new Set<number>(), problem = problemFor(label)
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
        const kind3 = file3 instanceof PDFRawStream ? nameOf(file3.dict.lookup(name('Subtype'))) : undefined
        const cffGids = (cff: CffFont) => [...cids].map(cid => cff.cid ? cff.charset.indexOf(cid) : cid).filter(g => g >= 0)
        if (file2 instanceof PDFRawStream || (file3 instanceof PDFRawStream && kind3 === 'OpenType')) {
          const p = sfntProgram((file2 ?? file3) as PDFRawStream, label)
          if (p.cff) cffGids(p.cff).forEach(g => p.gids.add(g))
          else {
            const map = kid.lookup(name('CIDToGIDMap'))
            let gid = (cid: number) => cid
            if (map instanceof PDFRawStream) { const table = decodeStream(map, 1 << 20).bytes; gid = cid => 2 * cid + 1 < table.length ? (table[2 * cid] << 8) | table[2 * cid + 1] : 0 }
            else if (map !== undefined && nameOf(map) !== 'Identity') throw new VerifyError('Ungültige CIDToGIDMap.')
            cids.forEach(cid => p.gids.add(gid(cid)))
          }
        } else if (file3 instanceof PDFRawStream && kind3 === 'CIDFontType0C') {
          const p = cffProgram(file3, label)
          cffGids(p.cff).forEach(g => p.gids.add(g))
        } else if (file3 !== undefined) throw new VerifyError('Unbekanntes Schriftprogramm.')
        else if (descriptor?.has(name('FontFile'))) throw new VerifyError('CID-Schrift mit Type1-Programm.')
        continue
      }
      const encoding = simpleEncoding(dict)
      const usedNames = new Set([...used].map(code => encoding.names[code]).filter((n): n is string => !!n))
      problem('differences', [...encoding.differences].filter(([code, glyph]) => glyph !== '.notdef' && !used.has(code)).map(([, glyph]) => glyph))
      if (subtype === 'Type3') {
        const procs = dict.lookup(name('CharProcs'))
        if (!(procs instanceof PDFDict)) throw new VerifyError('Type3-Schrift ohne CharProcs.')
        const empty = (stream: PDFRawStream) => { try { return contentTokens(latin1(decodeStream(stream).bytes)).every(t => t.kind !== 'operator' || t.raw === 'd0' || t.raw === 'd1') } catch { return false } }
        const lost = procs.entries().map(([key, value]) => [key.decodeText(), dict.context.lookup(value)] as const).filter(([key]) => key !== '.notdef' && !usedNames.has(key))
        problem('outline', lost.filter(([, stream]) => !(stream instanceof PDFRawStream && empty(stream))).map(([key]) => key))
        problem('glyph-name', lost.map(([key]) => key))
        continue
      }
      const descriptor = descriptorOf(dict)
      if (descriptor) claimed.add(descriptor)
      const file = descriptor?.lookup(name('FontFile')), file2 = descriptor?.lookup(name('FontFile2')), file3 = descriptor?.lookup(name('FontFile3'))
      const kind3 = file3 instanceof PDFRawStream ? nameOf(file3.dict.lookup(name('Subtype'))) : undefined
      let p: Program | undefined
      if (file instanceof PDFRawStream) {
        const t1 = p = type1Program(file, label)
        for (const code of used) for (const n of [encoding.names[code], t1.font.encoding.get(code)]) if (n) t1.names.add(n)
      } else if (file2 instanceof PDFRawStream || (file3 instanceof PDFRawStream && kind3 === 'OpenType')) {
        const s = p = sfntProgram((file2 ?? file3) as PDFRawStream, label)
        for (const code of used) simpleSfntGlyphs(s.sfnt, s.cff, code, encoding.names[code]).forEach(g => s.gids.add(g))
      } else if (file3 instanceof PDFRawStream && kind3 === 'Type1C') {
        const c = p = cffProgram(file3, label)
        for (const code of used) cffSimpleGlyphs(c.cff, code, encoding.names[code]).forEach(g => c.gids.add(g))
      } else if (file3 !== undefined) throw new VerifyError('Unbekanntes Schriftprogramm.')
      const charSet = descriptor?.lookup(name('CharSet'))
      if (descriptor && (charSet instanceof PDFString || charSet instanceof PDFHexString)) charSets.push({ label, descriptor, names: usedNames, program: p })
    } catch (error) {
      if (error instanceof Unsupported) problem('unsupported', [error.message])
      else unreadable(label, error)
    }
  }
  const keptNames = new Map<Program, Set<string>>()
  for (const p of new Set(programs.values())) {
    const problem = problemFor(p.label)
    try {
      if (p.kind === 'type1') keptNames.set(p, checkType1(p.font, p.names, problem))
      else if (p.kind === 'cff') { const kept = checkCff(p.cff, p.gids, problem); keptNames.set(p, new Set([...kept].map(g => cffGlyphName(p.cff, g)).filter((n): n is string => !!n))) }
      else checkSfnt(p.sfnt, p.cff, p.gids, problem)
    } catch (error) { unreadable(p.label, error) }
  }
  for (const { label, descriptor, names, program: p } of charSets) {
    const charSet = descriptor.lookup(name('CharSet')) as PDFString | PDFHexString
    const allowed = new Set([...names, ...(p ? keptNames.get(p) ?? [] : [])])
    problemFor(label)('charset', latin1(charSet.asBytes()).split('/').map(s => s.trim()).filter(n => n && n !== '.notdef' && !allowed.has(n)))
  }
  // A font program no font of the file claims would keep every outline unused.
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || nameOf(object.lookup(name('Type'))) !== 'FontDescriptor' || claimed.has(object)) continue
    if (['FontFile', 'FontFile2', 'FontFile3'].some(key => object.has(name(key)))) findings.push({ kind: 'font', font: nameOf(object.lookup(name('FontName'))) ?? 'Schriftprogramm', problem: 'outline', detail: 'Schriftprogramm ohne benutzte Schrift' })
  }
  return findings
}
