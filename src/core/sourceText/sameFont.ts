/** T21.8: a character missing from a paragraph's font subset may exist in
 * another subset of the SAME typeface elsewhere in the document. Same means:
 * same name without the subset tag, and identical outlines and widths for
 * every character both subsets contain. */
import { PDFDict, PDFName, PDFRef, PDFStream } from 'pdf-lib'
import type { PDFDocument, PDFObject } from 'pdf-lib'
import { declaredFontName, readFontDict } from './fontReader'
import { baseFontName } from './sourceTypes'
import type { SourceFont } from './sourceTypes'

export const typefaceName = baseFontName

/** Shared characters compared at most (enough to tell two typefaces apart). */
const COMPARE_LIMIT = 256

export function sameTypeface(reference: SourceFont, candidate: SourceFont): boolean {
  if (typefaceName(reference.name) !== typefaceName(candidate.name)) return false
  const theirs = new Map((candidate.insertable ?? []).map(([c, code, width]) => [c, { code, width }]))
  let compared = 0
  for (const [c, code, width] of reference.insertable ?? []) {
    const other = theirs.get(c)
    if (!other) continue
    const mine = reference.outline?.(code), their = candidate.outline?.(other.code)
    if (mine === undefined || their === undefined || !sameOutline(mine, their) || Math.abs(width - other.width) > 1e-6) return false
    if (++compared >= COMPARE_LIMIT) break
  }
  return compared > 0
}

const NUMBER = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi
/** Same drawing commands, coordinates equal up to the rounding of the scaling (1/100 unit). */
function sameOutline(a: string, b: string) {
  if (a === b) return true
  if (a.replace(NUMBER, '#') !== b.replace(NUMBER, '#')) return false
  const x = a.match(NUMBER) ?? [], y = b.match(NUMBER) ?? []
  return x.length === y.length && x.every((v, i) => Math.abs(Number(v) - Number(y[i])) <= 0.05)
}

/** Another subset that has a character the paragraph's subset lacks; found by its place: a page's resources, through the
 * Form XObjects named in `forms` (outermost first), and there the font `key` (decoded names; valid for these exact bytes). */
export interface Donor { font: SourceFont; page: number; forms: string[]; key: string; ref?: string; chars: string[] }

/** Fonts parsed per document at most: only names that match are read at all. */
const PARSE_LIMIT = 48
const PAGE_LIMIT = 2000
/** Form XObjects looked into per document, and how deep they may nest. Each is entered once, so a form whose resources lead
 *  back to itself ends there. */
const FORM_LIMIT = 512
const FORM_DEPTH = 12
/** Per document (SHA-256 of its bytes) and typeface: parsed candidates. A
 * worker may be reused, so the last few documents are kept. */
const cache = new Map<string, Map<string, Promise<Donor[]>>>()
const CACHE_DOCS = 4

/** Subsets of the paragraph's typefaces elsewhere in the document that can
 * write `chars`. Only resources whose declared name matches are parsed. */
export async function findDonors(doc: PDFDocument, digest: string, references: readonly SourceFont[], chars: readonly string[]): Promise<Map<string, Donor>> {
  const out = new Map<string, Donor>()
  for (const name of new Set(references.map(r => typefaceName(r.name)))) {
    const own = references.filter(r => typefaceName(r.name) === name)
    for (const donor of await candidates(doc, digest, name))
      for (const c of chars)
        if (!out.has(c) && donor.chars.includes(c) && own.some(r => sameTypeface(r, donor.font))) out.set(c, donor)
  }
  return out
}
function candidates(doc: PDFDocument, digest: string, name: string) {
  let docs = cache.get(digest)
  if (!docs) {
    cache.set(digest, (docs = new Map()))
    while (cache.size > CACHE_DOCS) cache.delete(cache.keys().next().value!)
  }
  let found = docs.get(name)
  if (!found) {
    const scanning = scan(doc, name)
    docs.set(name, (found = scanning))
    scanning.catch(() => { if (docs.get(name) === scanning) docs.delete(name) })
  }
  return found
}
async function scan(doc: PDFDocument, name: string): Promise<Donor[]> {
  const seen = new Set<string>(), out: Donor[] = []
  const walk: Walk = { doc, entered: new Set(), forms: 0 }
  let parsed = 0
  const pages = doc.getPages()
  for (let i = 0; i < Math.min(pages.length, PAGE_LIMIT); i++) {
    for (const { key, value, forms } of fontsIn(walk, pages[i].node.Resources(), [])) {
      const id = value instanceof PDFRef ? value.toString() : `${i}/${forms.join('/')}${key.toString()}`
      if (seen.has(id)) continue
      seen.add(id)
      const dict = doc.context.lookup(value)
      if (!(dict instanceof PDFDict) || typefaceName(declaredFontName(dict) ?? '') !== name) continue
      if (++parsed > PARSE_LIMIT) return out
      try {
        const font = await readFontDict(dict, key.decodeText())
        if (font.locked) continue
        const chars = (font.insertable ?? []).map(([c]) => c)
        if (chars.length) out.push({ font, page: i, forms, key: key.decodeText(), ref: value instanceof PDFRef ? value.toString() : undefined, chars })
      } catch { /* an unreadable subset is simply no donor */ }
    }
  }
  return out
}

interface Walk { doc: PDFDocument; entered: Set<string>; forms: number }
const dictIn = (owner: PDFDict | undefined, key: string): PDFDict | undefined => {
  try { return owner?.lookupMaybe(PDFName.of(key), PDFDict) } catch { return undefined }
}
/** The font resources of `resources` and of the Form XObjects drawn from there, nested ones too. */
function* fontsIn(walk: Walk, resources: PDFDict | undefined, forms: string[]): Generator<{ key: PDFName; value: PDFObject; forms: string[] }> {
  for (const [key, value] of dictIn(resources, 'Font')?.entries() ?? []) yield { key, value, forms }
  if (forms.length >= FORM_DEPTH) return
  for (const [key, value] of dictIn(resources, 'XObject')?.entries() ?? []) {
    // A stream is always indirect; an XObject drawn from several places is looked into once.
    if (!(value instanceof PDFRef) || walk.entered.has(value.toString())) continue
    if (walk.forms >= FORM_LIMIT) return
    walk.entered.add(value.toString())
    const form = walk.doc.context.lookup(value)
    if (!(form instanceof PDFStream) || form.dict.get(PDFName.of('Subtype')) !== PDFName.of('Form')) continue
    walk.forms++
    yield* fontsIn(walk, dictIn(form.dict, 'Resources'), [...forms, key.decodeText()])
  }
}

/** The font a donor names, looked up again in `doc` (a fresh load of the same bytes). */
export function donorValue(doc: PDFDocument, donor: Pick<Donor, 'page' | 'forms' | 'key'>): PDFObject | undefined {
  let resources = doc.getPages()[donor.page]?.node.Resources()
  for (const name of donor.forms) {
    const form = doc.context.lookup(dictIn(resources, 'XObject')?.get(PDFName.of(name)))
    resources = form instanceof PDFStream ? dictIn(form.dict, 'Resources') : undefined
  }
  return dictIn(resources, 'Font')?.get(PDFName.of(donor.key))
}
