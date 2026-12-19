/**
 * Where the verifier's findings lie, when all of them are a redacted word in a form field or comment the file keeps
 * (Claude review 3). It only names places: the verdict stays the verifier's, and a run with such a finding applies nothing.
 */
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, type PDFDocument, type PDFObject } from 'pdf-lib'
import { nameOf } from './fonts'
import type { PageFrame } from './geometry'
import type { StreamText } from './paint'
import type { Residue, ResiduePlace, VerifyFinding } from './types'

const key = PDFName.of
const refText = (ref: PDFRef) => `${ref.objectNumber} ${ref.generationNumber} R`

/** A box in default user space as a place in page display coordinates (the inverse of `areaInUserSpace`). */
function placeOf(rect: readonly number[], frame: PageFrame, pageIndex: number): ResiduePlace {
  const w = frame.box.x1 - frame.box.x0, h = frame.box.y1 - frame.box.y0
  const toDisplay = (x: number, y: number): [number, number] => {
    const u = x - frame.box.x0, v = y - frame.box.y0
    const [dx, dy] = frame.rotation === 90 ? [v, w - u] : frame.rotation === 180 ? [w - u, h - v] : frame.rotation === 270 ? [h - v, u] : [u, v]
    return [dx * frame.unit, dy * frame.unit]
  }
  const [ax, ay] = toDisplay(rect[0], rect[1]), [bx, by] = toDisplay(rect[2], rect[3])
  return { pageIndex, x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) }
}
const rectOf = (dict: PDFDict) => {
  const rect = dict.lookup(key('Rect'))
  const values = rect instanceof PDFArray ? rect.asArray().map(item => item instanceof PDFNumber ? item.asNumber() : NaN) : []
  return values.length === 4 && values.every(Number.isFinite) ? values : undefined
}
const partialName = (dict: PDFDict) => {
  const t = dict.lookup(key('T'))
  if (!(t instanceof PDFString) && !(t instanceof PDFHexString)) return undefined
  try { return t.decodeText() } catch { return undefined }
}

export function locateResidues(doc: PDFDocument, findings: readonly VerifyFinding[], texts: readonly StreamText[], frames: readonly PageFrame[]): Residue[] | undefined {
  if (!findings.length) return undefined
  const context = doc.context
  const owners: Residue[] = [], byObject = new Map<PDFObject, Residue>()
  const fieldNamed = (name: string) => {
    let field = owners.find((o): o is Extract<Residue, { kind: 'field' }> => o.kind === 'field' && o.name === name)
    if (!field) owners.push(field = { kind: 'field', name, places: [] })
    return field
  }
  /** The annotation's appearance streams (every state) and the forms they draw belong to it too. */
  const appearance = (annot: PDFDict, to: Residue) => {
    const seen = new Set<PDFObject>()
    const visit = (value: PDFObject | undefined, depth: number) => {
      const object = value instanceof PDFRef ? context.lookup(value) : value
      if (!object || seen.has(object) || depth > 8) return
      seen.add(object)
      if (object instanceof PDFRawStream) {
        claim(object, to)
        const forms = object.dict.lookup(key('Resources'))
        const xobjects = forms instanceof PDFDict ? forms.lookup(key('XObject')) : undefined
        if (xobjects instanceof PDFDict) for (const [, item] of xobjects.entries()) visit(item, depth + 1)
      } else if (object instanceof PDFDict) for (const [, item] of object.entries()) visit(item, depth + 1)
    }
    visit(annot.get(key('AP')), 0)
  }
  const claim = (object: PDFObject, to: Residue) => { if (!byObject.has(object)) byObject.set(object, to) }

  doc.getPages().forEach((page, pageIndex) => {
    const annots = page.node.lookup(key('Annots'))
    if (!(annots instanceof PDFArray)) return
    for (const item of annots.asArray()) {
      const annot = context.lookup(item)
      if (!(annot instanceof PDFDict)) continue
      const subtype = nameOf(annot.lookup(key('Subtype'))) ?? '?'
      // A popup shows its parent's text: it belongs to that comment.
      if (subtype === 'Popup') continue
      const rect = rectOf(annot)
      const place = rect ? [placeOf(rect, frames[pageIndex], pageIndex)] : []
      if (subtype === 'Widget') {
        // The widget and every field above it: each named by its full name, each with this widget's place.
        const chain: PDFDict[] = []
        for (let node: PDFObject | undefined = annot; node instanceof PDFDict && chain.length < 32 && !chain.includes(node); node = node.lookup(key('Parent'))) chain.push(node)
        const names = chain.map(partialName)
        chain.forEach((node, depth) => {
          const full = names.slice(depth).reverse().filter(Boolean).join('.')
          if (!full) return
          const field = fieldNamed(full)
          for (const p of place) if (!field.places.includes(p)) field.places.push(p)
          claim(node, field)
          if (depth === 0) appearance(annot, field)
        })
        continue
      }
      const comment: Residue = { kind: 'comment', subtype, places: place }
      owners.push(comment)
      claim(annot, comment)
      appearance(annot, comment)
      const popup = annot.lookup(key('Popup'))
      if (popup instanceof PDFDict) { claim(popup, comment); appearance(popup, comment) }
    }
  })

  const refs = new Map<string, PDFObject>()
  for (const [ref, object] of context.enumerateIndirectObjects()) refs.set(refText(ref), object)
  const shown = new Map<string, PDFDict>()
  for (const text of texts) if (text.annotation) shown.set(text.where, text.annotation)
  const ownerOfAnnotation = (annot: PDFDict) => byObject.get(annot)
  const found = new Set<Residue>(), located = new Set<number>()
  const unlocated: number[] = []
  for (const finding of findings) {
    if (finding.kind !== 'canary') return undefined
    const object = refs.get(finding.object), annot = shown.get(finding.object)
    const residue = object ? byObject.get(object) : annot ? ownerOfAnnotation(annot) : undefined
    if (residue) { found.add(residue); located.add(finding.canary); continue }
    // The file's bytes hold every uncompressed object: a hit there is explained when the same word was placed above.
    if (finding.object === 'Datei') { unlocated.push(finding.canary); continue }
    return undefined
  }
  if (!found.size || unlocated.some(canary => !located.has(canary))) return undefined
  if ([...found].some(residue => !residue.places.length)) return undefined
  return owners.filter(residue => found.has(residue))
}
