// Pages often share one resource dictionary (scanners put every page's image into it). Copying a kept page copies that whole
// dictionary, and with it the images and fonts of pages that were left out (Codex review 3). Before a subset of pages is copied
// out, each kept page, form XObject, tiling pattern, Type3 font and annotation appearance gets a dictionary of only what its
// content uses. Whatever of a left-out page's resources is still reachable without being used refuses the operation.
import { PDFArray, PDFDict, PDFName, PDFPageLeaf, PDFPageTree, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream, type PDFDocument, type PDFObject } from 'pdf-lib'
import { resourceUses } from './redactionSafety'
import { MessageError, msg } from '../../i18n'

const key = PDFName.of
type Uses = Map<string, Set<string>>
const DEVICE_SPACES = new Set(['DeviceGray', 'DeviceRGB', 'DeviceCMYK'])

export function thinOmittedResources(doc: PDFDocument, indices: ReadonlySet<number>): void {
  const pages = doc.getPages()
  if (pages.every((_, index) => indices.has(index))) return
  const context = doc.context
  const resolve = (value: PDFObject | undefined) => (value instanceof PDFRef ? context.lookup(value) : value)
  const isPage = (object: PDFObject | undefined) => object instanceof PDFPageLeaf || object instanceof PDFPageTree ||
    (object instanceof PDFDict && ['/Page', '/Pages', '/Catalog'].includes(object.get(key('Type'))?.toString() ?? ''))

  /** Every object below `start`; never into a page, the page tree or the catalog (detachOmittedPages answers for those). */
  const closure = (start: PDFObject | undefined, into: Set<PDFObject>, stopAt?: ReadonlySet<PDFObject>, skipped?: Set<PDFObject>) => {
    const queue = [start]
    while (queue.length) {
      const object = resolve(queue.pop())
      if (object === undefined || into.has(object) || isPage(object)) continue
      if (stopAt?.has(object)) { skipped?.add(object); continue }
      into.add(object)
      if (object instanceof PDFArray) queue.push(...object.asArray())
      else if (object instanceof PDFStream) queue.push(...object.dict.entries().map(([, value]) => value))
      else if (object instanceof PDFDict) queue.push(...object.entries().map(([, value]) => value))
    }
  }

  // What the left-out pages could draw: anything only they use must not come along.
  const omittedReach = new Set<PDFObject>()
  pages.forEach((page, index) => { if (!indices.has(index)) closure(page.node.Resources(), omittedReach) })

  const textOf = (raw: PDFObject | undefined): string => {
    const object = resolve(raw)
    if (object instanceof PDFArray) return object.asArray().map(textOf).join('\n')
    if (!(object instanceof PDFRawStream)) throw new Error('no content stream')
    return Array.from(decodePDFRawStream(object).decode(), byte => String.fromCharCode(byte)).join('')
  }
  const merge = (into: Uses, from: Uses) => {
    for (const [category, names] of from) {
      const set = into.get(category) ?? new Set<string>()
      for (const name of names) set.add(name)
      into.set(category, set)
    }
  }
  /** Names the content uses, or undefined when the app cannot read it. */
  const usesOf = (streams: PDFObject[]): Uses | undefined => {
    try {
      const uses: Uses = new Map()
      for (const stream of streams) merge(uses, resourceUses(textOf(stream)))
      return uses
    } catch {
      return undefined
    }
  }

  const done = new Set<PDFObject>()
  /** Resource dictionaries kept whole because their content could not be read. */
  const kept = new Set<PDFDict>()
  const charProcs = (font: PDFDict) => {
    const procs = font.lookupMaybe(key('CharProcs'), PDFDict)
    return procs ? procs.entries().map(([, value]) => value) : []
  }
  /** A new dictionary with only the entries `content` uses, or undefined when that cannot be told. */
  const thin = (resources: PDFDict | undefined, content: PDFObject[]): PDFDict | undefined => {
    const uses = usesOf(content)
    if (!uses) return undefined
    // Glyphs of a Type3 font without resources of its own draw with the page's.
    const fonts = resources?.lookupMaybe(key('Font'), PDFDict), expanded = new Set<string>()
    for (let changed = true; changed;) {
      changed = false
      for (const name of uses.get('Font') ?? []) {
        if (expanded.has(name)) continue
        expanded.add(name)
        const font = resolve(fonts?.get(key(name)))
        if (!(font instanceof PDFDict) || font.get(key('Subtype'))?.toString() !== '/Type3' || font.has(key('Resources'))) continue
        const glyphs = usesOf(charProcs(font))
        if (!glyphs) return undefined
        merge(uses, glyphs)
        changed = true
      }
    }
    const result = context.obj({})
    for (const [category, names] of uses) {
      const old = resources?.lookupMaybe(key(category), PDFDict), entries = context.obj({})
      for (const name of names) {
        const raw = old?.get(key(name))
        // A missing resource is the file's own fault; there is nothing to carry.
        if (!raw) continue
        entries.set(key(name), raw)
        const object = resolve(raw)
        if (object instanceof PDFRawStream) thinStream(object, resources)
        else if (object instanceof PDFDict && category === 'Font' && object.get(key('Subtype'))?.toString() === '/Type3') thinOwn(object, charProcs(object))
        else if (object instanceof PDFDict && category === 'ExtGState') {
          const group = resolve(object.lookupMaybe(key('SMask'), PDFDict)?.get(key('G')))
          if (group instanceof PDFRawStream) thinStream(group, resources)
        }
      }
      if (entries.keys().length) result.set(key(category), entries)
    }
    return result
  }
  /** An object with resources of its own (a Type3 font): they shrink to what `content` uses. */
  const thinOwn = (owner: PDFDict, content: PDFObject[], inherited?: PDFDict) => {
    if (done.has(owner)) return
    done.add(owner)
    const resources = owner.lookupMaybe(key('Resources'), PDFDict) ?? inherited
    if (!resources) return
    const next = thin(resources, content)
    if (next) owner.set(key('Resources'), next)
    else kept.add(resources)
  }
  const thinStream = (stream: PDFRawStream, inherited?: PDFDict) => {
    const dict = stream.dict
    if (dict.get(key('Subtype'))?.toString() === '/Form' || dict.has(key('PatternType'))) {
      if (done.has(stream)) return
      done.add(stream)
      const resources = dict.lookupMaybe(key('Resources'), PDFDict) ?? inherited
      if (!resources) return
      const next = thin(resources, [stream])
      if (next) dict.set(key('Resources'), next)
      else kept.add(resources)
    } else if (dict.get(key('Subtype'))?.toString() === '/Image') {
      // An image naming its colour space keeps it once the dictionary that named it is gone.
      const color = dict.get(key('ColorSpace'))
      if (color instanceof PDFName && !DEVICE_SPACES.has(color.decodeText())) {
        const resolved = inherited?.lookupMaybe(key('ColorSpace'), PDFDict)?.get(color)
        if (resolved) dict.set(key('ColorSpace'), resolved)
      }
    }
  }
  const appearances = (annotation: PDFObject | undefined) => {
    const dict = resolve(annotation)
    if (!(dict instanceof PDFDict)) return
    const states = dict.lookupMaybe(key('AP'), PDFDict)
    for (const [, raw] of states?.entries() ?? []) {
      const object = resolve(raw)
      if (object instanceof PDFRawStream) thinStream(object)
      else if (object instanceof PDFDict) for (const [, value] of object.entries()) {
        const stream = resolve(value)
        if (stream instanceof PDFRawStream) thinStream(stream)
      }
    }
  }

  const keptPages = pages.filter((_, index) => indices.has(index))
  for (const page of keptPages) {
    const resources = page.node.Resources(), contents = page.node.get(key('Contents'))
    if (resources) {
      const next = thin(resources, contents ? [contents] : [])
      // Inherited resources move onto the page, so the copy and the check below see the same dictionary.
      page.node.set(key('Resources'), next ?? page.node.getInheritableAttribute(key('Resources'))!)
      if (!next) kept.add(resources)
    }
    for (const annotation of page.node.Annots()?.asArray() ?? []) appearances(annotation)
  }

  // A dictionary that also served a left-out page and was not thinned: what it reaches is only allowed if used elsewhere.
  const shared = new Set<PDFObject>()
  const resourceDict = (resources: PDFDict | undefined) => {
    if (!resources) return
    shared.add(resources)
    for (const [, value] of resources.entries()) { const category = resolve(value); if (category instanceof PDFDict) shared.add(category) }
  }
  pages.forEach((page, index) => { if (!indices.has(index)) resourceDict(page.node.Resources()) })
  for (const object of omittedReach) {
    const dict = object instanceof PDFStream ? object.dict : object instanceof PDFDict ? object : undefined
    resourceDict(dict?.lookupMaybe(key('Resources'), PDFDict))
  }
  const form = resolve(doc.catalog.get(key('AcroForm')))
  const leaked = () => {
    const used = new Set<PDFObject>(), entered = new Set<PDFObject>(), doubtful = new Set<PDFObject>()
    for (const page of keptPages) for (const [name, value] of page.node.entries()) if (name.toString() !== '/Parent') closure(value, used, shared, entered)
    if (form instanceof PDFDict) closure(form, used, shared, entered)
    for (const dict of entered) closure(dict, doubtful)
    return [...doubtful].filter(object => object instanceof PDFStream && omittedReach.has(object) && !used.has(object))
  }
  if (!leaked().length) return
  // The form's default resources can be the pages' own dictionary: they keep what the fields' appearances name.
  if (form instanceof PDFDict && form.has(key('DR'))) {
    const defaults = [form, ...doc.getForm().acroForm.getAllFields().map(([field]) => field.dict),
      ...doc.getForm().getFields().flatMap(field => field.acroField.getWidgets().map(widget => widget.dict))]
    const uses: Uses = new Map()
    for (const dict of defaults) {
      const da = dict.lookup(key('DA'))
      if (da && 'decodeText' in da && typeof da.decodeText === 'function') {
        try { merge(uses, resourceUses(da.decodeText())) } catch { throw new MessageError(msg('pages.omittedResources')) }
      }
    }
    const old = form.lookupMaybe(key('DR'), PDFDict), next = context.obj({})
    for (const [category, names] of uses) {
      const entries = context.obj({}), from = old?.lookupMaybe(key(category), PDFDict)
      for (const name of names) { const raw = from?.get(key(name)); if (raw) entries.set(key(name), raw) }
      if (entries.keys().length) next.set(key(category), entries)
    }
    form.set(key('DR'), next)
  }
  if (leaked().length) throw new MessageError(msg('pages.omittedResources'))
}
