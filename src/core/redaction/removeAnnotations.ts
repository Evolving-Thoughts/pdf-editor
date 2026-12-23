/**
 * Annotations under an area (T26.3): every annotation whose rectangle touches an
 * area is removed (its popup with it); a form field widget is first flattened
 * into the page, so the walk removes what of its appearance lies in the area and
 * the rest stays as visible as it was. Fields outside stay fields. An annotation outside whose
 * appearance draws into an area, a field viewers rebuild (NeedAppearances) or a
 * field that keeps a widget outside falls back with `annotation-appearance`.
 */
import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFDocument, type PDFObject, type PDFPage } from 'pdf-lib'
import { StreamResources, walk, type PageScope } from './removeContent'
import { boundsOf, compose, IDENTITY, overlaps, pdfNumber, quad, type Box, type Matrix } from './removeGeometry'
import { Fallback, fallback } from './removePlan'
import { contentTokens } from '../sourceText/contentTokens'
import { CONTENT_LIMIT, decode, latin1 } from './removeStreams'
import { msg } from '../../i18n'

interface AnnotationPlan {
  /** Content that draws the flattened widgets, already walked (appended after the page content). */
  draws: string
  apply(): PDFRef[]
}

const numbersOf = (dict: PDFDict, key: string) => { const v = dict.lookup(PDFName.of(key)); return v instanceof PDFArray ? v.asArray().map(x => Number(dict.context.lookup(x)?.toString())) : undefined }

/** The matrix that maps an appearance stream into its annotation rectangle (ISO 32000, 12.5.5). */
function appearanceMatrix(form: PDFRawStream, rect: Box): Matrix {
  const bbox = numbersOf(form.dict, 'BBox'), matrix = (numbersOf(form.dict, 'Matrix') ?? [...IDENTITY]) as unknown as Matrix
  if (!bbox || bbox.length !== 4 || !bbox.every(Number.isFinite) || matrix.length !== 6 || !matrix.every(Number.isFinite)) return fallback('annotation-appearance', msg('redaction.annotation.hasInvalidAppearance'))
  const b = boundsOf(quad(matrix, { x0: bbox[0], y0: bbox[1], x1: bbox[2], y1: bbox[3] }))
  const sx = b.x1 - b.x0 > 1e-9 ? (rect.x1 - rect.x0) / (b.x1 - b.x0) : 1, sy = b.y1 - b.y0 > 1e-9 ? (rect.y1 - rect.y0) / (b.y1 - b.y0) : 1
  return compose(matrix, [sx, 0, 0, sy, rect.x0 - b.x0 * sx, rect.y0 - b.y0 * sy])
}
function rectOf(annot: PDFDict): Box {
  const values = numbersOf(annot, 'Rect') ?? []
  if (values.length !== 4 || !values.every(Number.isFinite)) return fallback('annotation-appearance', msg('redaction.annotation.hasNoValidRectangle'))
  return { x0: Math.min(values[0], values[2]), y0: Math.min(values[1], values[3]), x1: Math.max(values[0], values[2]), y1: Math.max(values[1], values[3]) }
}
/** Every appearance stream of an annotation (all states of /N, /R, /D). */
function appearances(annot: PDFDict): PDFRawStream[] {
  const ap = annot.lookup(PDFName.of('AP'))
  if (!(ap instanceof PDFDict)) return []
  return ['N', 'R', 'D'].flatMap(key => {
    const value = ap.lookup(PDFName.of(key))
    return value instanceof PDFRawStream ? [value] : value instanceof PDFDict ? value.values().map(v => annot.context.lookup(v)).filter((v): v is PDFRawStream => v instanceof PDFRawStream) : []
  })
}
/** The normal appearance a viewer shows (the /AS state for a dictionary of states), as a reference. */
function shownAppearance(annot: PDFDict): PDFRef | undefined {
  const ap = annot.lookup(PDFName.of('AP')), normal = ap instanceof PDFDict ? ap.get(PDFName.of('N')) : undefined
  const resolved = annot.context.lookup(normal)
  if (normal instanceof PDFRef && resolved instanceof PDFRawStream) return normal
  if (resolved instanceof PDFDict) {
    const state = annot.lookup(PDFName.of('AS')), chosen = state instanceof PDFName ? resolved.get(state) : undefined
    if (chosen instanceof PDFRef && annot.context.lookup(chosen) instanceof PDFRawStream) return chosen
    if (chosen === undefined) return undefined
  }
  if (normal === undefined) return undefined
  return fallback('annotation-appearance', msg('redaction.annotation.appearanceFieldCannotRead'))
}
const flags = (annot: PDFDict) => { const f = annot.lookup(PDFName.of('F')); return f instanceof PDFNumber ? f.asNumber() : 0 }
/** The field a widget belongs to: the widget itself when it carries the field entries. */
function fieldOf(widget: PDFDict, ref: PDFObject): { dict: PDFDict; ref: PDFObject } {
  const parent = widget.get(PDFName.of('Parent'))
  if (widget.has(PDFName.of('T')) || !(parent instanceof PDFRef)) return { dict: widget, ref }
  const dict = widget.context.lookup(parent)
  return dict instanceof PDFDict ? { dict, ref: parent } : fallback('annotation-appearance', msg('redaction.annotation.formFieldCannotRead'))
}
/** Entries of a field that hold what it shows or says: inherited by its kids, so they stay with any kid that stays. */
const FIELD_CONTENT = ['V', 'DV', 'TU', 'TM', 'Opt', 'RV', 'AA']
/** An empty text says nothing: forms made from XFA carry `/V ()` at their root. */
const saysSomething = (field: PDFDict, key: string) => {
  const value = field.lookup(PDFName.of(key))
  if (value instanceof PDFString || value instanceof PDFHexString) return value.asBytes().length > 0
  return value !== undefined && value !== PDFNull
}
/** Whether every widget below `node` is removed (the node itself, or all its kids, all the way down). */
function allRemoved(node: PDFDict, removed: ReadonlySet<PDFDict>, depth = 0): boolean {
  if (removed.has(node)) return true
  const kids = node.lookup(PDFName.of('Kids'))
  if (!(kids instanceof PDFArray) || depth > 32) return false
  return kids.asArray().every(kid => { const dict = node.context.lookup(kid); return dict instanceof PDFDict && allRemoved(dict, removed, depth + 1) })
}
/** Gemini review 12: a value higher up the field tree, kept alive by a field outside the area, would stay in the file. The whole
 *  chain is checked; one that cannot be read, or that holds content and keeps living, sends the page to its image. */
function checkAncestors(field: PDFDict, removed: ReadonlySet<PDFDict>) {
  const seen = new Set<PDFDict>([field])
  for (let up = field.get(PDFName.of('Parent')); up !== undefined;) {
    const parent = field.context.lookup(up)
    if (!(parent instanceof PDFDict) || seen.has(parent)) return fallback('annotation-appearance', msg('redaction.annotation.formFieldCannotRead'))
    seen.add(parent)
    if (FIELD_CONTENT.some(key => saysSomething(parent, key)) && !allRemoved(parent, removed))
      fallback('annotation-appearance', msg('redaction.annotation.parentFieldWouldKeepValueOutside'))
    up = parent.get(PDFName.of('Parent'))
  }
}
const hasValue = (field: PDFDict) => { const v = field.lookup(PDFName.of('V')); return v !== undefined && v !== PDFNull && v.toString() !== '()' && v.toString() !== '<>' }

/** What the appearance of a field without content can hold at most: many fields of a form look the same then, byte for byte,
 *  and the other ones are no leftover of the one redacted. */
function showsNothing(field: PDFDict, widget: PDFDict): boolean {
  const type = [widget, field].map(dict => dict.lookup(PDFName.of('FT'))?.toString()).find(Boolean)
  if (type === '/Btn') return widget.lookup(PDFName.of('AS'))?.toString() === '/Off'
  return (type === '/Tx' || type === '/Ch') && !hasValue(field)
}
/** Whether an appearance draws anything but lines and shapes. */
const drawsText = (form: PDFRawStream) => contentTokens(latin1(decode(form, CONTENT_LIMIT, 'annotation-appearance', 'annotation-appearance')), 0, { length: CONTENT_LIMIT, tokens: 4_000_000 })
  .some((token, index, all) => token.kind === 'operator' && (['Do', 'BI', 'sh'].includes(token.raw) || ['Tj', 'TJ', "'", '"'].includes(token.raw) && !['<>', '()', '[]'].includes(all[index - 1]?.raw.replace(/\s/g, ''))))
/** A field shown in several places that holds nothing but its name and tooltip: those belong to the widgets that stay just as
 *  much, and nothing it shows was under an area. A value, a choice list, a script, or a text that only an appearance shows
 *  keeps the page from being rewritten. */
function sharedEmptyField(field: PDFDict): boolean {
  const kids = field.lookup(PDFName.of('Kids'))
  if (!(kids instanceof PDFArray) || field.has(PDFName.of('MK')) || field.has(PDFName.of('AP'))) return false
  for (const kid of kids.asArray()) {
    const widget = field.context.lookup(kid), look = widget instanceof PDFDict ? widget.lookup(PDFName.of('MK')) : undefined
    if (!(widget instanceof PDFDict) || widget !== field && [...FIELD_CONTENT, 'Contents'].some(key => saysSomething(widget, key)) || look instanceof PDFDict && ['CA', 'RC', 'AC', 'I', 'RI', 'IX'].some(key => look.has(PDFName.of(key))) || appearances(widget).some(drawsText)) return false
  }
  const seen = new Set<PDFDict>()
  for (let node: PDFObject | undefined = field; node !== undefined; node = node.lookup(PDFName.of('Parent'))) {
    if (!(node instanceof PDFDict) || seen.has(node)) return false
    seen.add(node)
    const own = node
    if (FIELD_CONTENT.some(key => key !== 'TU' && saysSomething(own, key))) return false
  }
  return true
}

/** `earlier`: widgets already removed from other pages; their fields still list them until the end. */
export function planAnnotations(page: PDFPage, pageScope: PageScope, resources: StreamResources, earlier: ReadonlySet<PDFRef> = new Set()): AnnotationPlan {
  // An annotation goes by the whole area, its letters too.
  const scope: PageScope = { ...pageScope, letters: undefined }
  const context = page.doc.context, annots = page.node.lookup(PDFName.of('Annots'))
  if (annots === undefined) return { draws: '', apply: () => [] }
  if (!(annots instanceof PDFArray)) return fallback('annotation-appearance', msg('redaction.annotation.annotationsPageCannotRead'))
  const entries = annots.asArray(), removed = new Set<PDFDict>(), draws: string[] = []
  const widgets: { annot: PDFDict; ref: PDFObject }[] = []
  for (const ref of entries) {
    const annot = context.lookup(ref)
    if (!(annot instanceof PDFDict)) continue
    const rect = rectOf(annot), subtype = annot.lookup(PDFName.of('Subtype'))?.toString()
    if (scope.areas.some(a => overlaps(quad(IDENTITY, rect), a.box))) {
      if (subtype === '/Popup') continue
      removed.add(annot)
      if (subtype === '/Widget') widgets.push({ annot, ref })
      continue
    }
    for (const form of appearances(annot)) {
      try {
        const own = form.dict.lookup(PDFName.of('Resources'))
        const probe: PageScope = { ...scope, counts: { glyphs: 0, images: 0, paths: 0, annotations: 0 }, marked: [] }
        const text = latin1(decode(form, CONTENT_LIMIT, 'annotation-appearance', 'annotation-appearance'))
        if (walk(probe, text, new StreamResources(own instanceof PDFDict ? own : undefined, context), appearanceMatrix(form, rect), 1).changed) fallback('annotation-appearance', msg('redaction.annotation.appearanceDrawsIntoArea'))
      } catch (error) {
        if (error instanceof Fallback && error.reason !== 'annotation-appearance') fallback('annotation-appearance', error.msg)
        throw error
      }
    }
  }
  for (const ref of entries) {
    const annot = context.lookup(ref), parent = annot instanceof PDFDict ? annot.lookup(PDFName.of('Parent')) : undefined
    if (annot instanceof PDFDict && annot.lookup(PDFName.of('Subtype'))?.toString() === '/Popup' && parent instanceof PDFDict && removed.has(parent)) removed.add(annot)
  }
  const fields: { dict: PDFDict; ref: PDFObject }[] = []
  if (widgets.length) {
    const form = page.doc.catalog.lookup(PDFName.of('AcroForm')), need = form instanceof PDFDict ? form.lookup(PDFName.of('NeedAppearances')) : undefined
    if (need instanceof PDFBool && need.asBoolean()) fallback('annotation-appearance', msg('redaction.annotation.fieldsRedrawnByViewer'))
    for (const { annot, ref } of widgets) {
      const field = fieldOf(annot, ref)
      let shared = false
      if (field.dict !== annot) {
        const kids = field.dict.lookup(PDFName.of('Kids'))
        const stays = !(kids instanceof PDFArray) || kids.asArray().some(k => !removed.has(context.lookup(k) as PDFDict) && !(k instanceof PDFRef && earlier.has(k)))
        if (stays && !(kids instanceof PDFArray && ref instanceof PDFRef && kids.asArray().includes(ref) && sharedEmptyField(field.dict)))
          fallback('annotation-appearance', msg('redaction.annotation.fieldWouldKeepValueOutsideArea'))
        shared = stays
      }
      if (!shared) {
        checkAncestors(field.dict, removed)
        if (!fields.some(f => f.dict === field.dict)) fields.push(field)
      }
      if (flags(annot) & (2 | 32)) continue
      const shown = shownAppearance(annot)
      if (!shown) { if (hasValue(field.dict)) fallback('annotation-appearance', msg('redaction.annotation.fieldWithValueHasNoAppearance')); continue }
      if (showsNothing(field.dict, annot)) (scope.frames ??= new Map()).set(shown, rectOf(annot))
      const form = context.lookup(shown) as PDFRawStream, matrix = appearanceMatrix(form, rectOf(annot))
      // An appearance is a form by definition; drawn as page content it has to say so itself (the I-9 leaves it out).
      if (!form.dict.has(PDFName.of('Subtype'))) form.dict.set(PDFName.of('Subtype'), PDFName.of('Form'))
      const drawn = `q ${matrix.map(pdfNumber).join(' ')} cm /${resources.add('XObject', shown)} Do Q`
      // A field on a layer stays on it: one the viewer hides must not become visible as page content.
      const layer = annot.get(PDFName.of('OC'))
      draws.push(layer ? `/OC /${resources.add('Properties', layer instanceof PDFRef ? layer : context.register(layer))} BDC ${drawn} EMC` : drawn)
    }
  }
  scope.counts.annotations += [...removed].filter(a => a.lookup(PDFName.of('Subtype'))?.toString() !== '/Popup').length
  const walked = draws.length ? walk(scope, draws.join('\n'), resources, IDENTITY, 0) : undefined
  return {
    draws: walked?.text ?? '',
    apply() {
      if (!removed.size) return []
      const kept = entries.filter(ref => !removed.has(context.lookup(ref) as PDFDict))
      if (kept.length) page.node.set(PDFName.of('Annots'), context.obj(kept)); else page.node.delete(PDFName.of('Annots'))
      const gone = new Set(entries.filter((ref): ref is PDFRef => ref instanceof PDFRef && removed.has(context.lookup(ref) as PDFDict)))
      for (const field of fields) {
        let current: { dict: PDFDict; ref: PDFObject } | undefined = field
        while (current) {
          if (current.ref instanceof PDFRef) gone.add(current.ref)
          const up = current.dict.get(PDFName.of('Parent')), parent: PDFObject | undefined = context.lookup(up)
          const kids: PDFObject | undefined = parent instanceof PDFDict ? parent.lookup(PDFName.of('Kids')) : undefined
          current = up instanceof PDFRef && parent instanceof PDFDict && kids instanceof PDFArray && kids.asArray().every(k => k instanceof PDFRef && gone.has(k)) ? { dict: parent, ref: up } : undefined
        }
      }
      return [...gone]
    },
  }
}

/**
 * Deletes every reference to a removed object (annotation, field): dictionary
 * entries go, array elements go (pairs in number and name trees become null), and
 * structure elements lose the object reference and their ActualText/Alt/E/Lang.
 */
export function scrubReferences(doc: PDFDocument, removed: ReadonlySet<PDFRef>, stripObjects: (doc: PDFDocument, removed: ReadonlySet<PDFRef>) => void) {
  if (!removed.size) return
  stripObjects(doc, removed)
  const seen = new Set<PDFObject>()
  const visit = (value: PDFObject, pairs: boolean) => {
    if (seen.has(value)) return
    seen.add(value)
    if (value instanceof PDFStream) visit(value.dict, false)
    else if (value instanceof PDFDict) {
      for (const [key, entry] of value.entries()) {
        if (entry instanceof PDFRef) { if (removed.has(entry)) value.delete(key) }
        else visit(entry, ['Nums', 'Names'].includes(key.decodeText()))
      }
    } else if (value instanceof PDFArray) {
      for (let i = value.size() - 1; i >= 0; i--) {
        const entry = value.get(i)
        if (entry instanceof PDFRef) { if (removed.has(entry)) { if (pairs) value.set(i, PDFNull); else value.remove(i) } }
        else visit(entry, false)
      }
    }
  }
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) if (!removed.has(ref)) visit(object, false)
  for (const value of Object.values(doc.context.trailerInfo)) if (value && !(value instanceof PDFRef)) visit(value, false)
}
