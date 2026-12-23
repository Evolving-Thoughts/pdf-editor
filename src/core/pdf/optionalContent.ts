// Layers (optional content) in a rebuilt document. The pages bring their layer dictionaries along, but what is switched off
// stands in the catalog (/OCProperties): without it every hidden layer shows. Only layers the carried pages refer to arrive.
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFStream, PDFString, type PDFObject, type PDFObjectCopier } from 'pdf-lib'

const key = PDFName.of
const MAX_DEPTH = 32
/** Entries read of one visibility expression; arrays shared among branches could otherwise multiply without end. */
const MAX_EXPRESSION = 10_000
const MAX_ORDER = 20_000
const nameOf = (value: PDFObject | undefined) => (value instanceof PDFName ? value.decodeText() : undefined)
const isText = (value: PDFObject | undefined): value is PDFString | PDFHexString => value instanceof PDFString || value instanceof PDFHexString

const listOf = (dict: PDFDict | undefined, name: string): PDFObject[] => {
  const value = dict?.lookup(key(name))
  return value instanceof PDFArray ? value.asArray() : []
}
const configOf = (doc: PDFDocument): PDFDict | undefined => {
  const properties = doc.catalog.lookup(key('OCProperties')), config = properties instanceof PDFDict ? properties.lookup(key('D')) : undefined
  return config instanceof PDFDict ? config : undefined
}
/** The registered layers, in the file's order. One that is not registered is always shown, before and after. */
function layersOf(doc: PDFDocument): PDFRef[] {
  const properties = doc.catalog.lookup(key('OCProperties'))
  if (!(properties instanceof PDFDict) || !configOf(doc)) return []
  return [...new Set(listOf(properties, 'OCGs').filter((ref): ref is PDFRef => ref instanceof PDFRef && doc.context.lookup(ref) instanceof PDFDict))]
}
function intentsOf(dict: PDFDict | undefined): string[] {
  const value = dict?.lookup(key('Intent'))
  const names = value instanceof PDFArray ? value.asArray().map(item => nameOf(dict!.context.lookup(item))) : [nameOf(value)]
  const known = names.filter((name): name is string => name !== undefined)
  return known.length ? known : ['View']
}

const USAGE_STATES = [['Print', 'PrintState'], ['View', 'ViewState'], ['Export', 'ExportState']] as const
const USAGE_CATEGORIES = new Set(['Print', 'View', 'Export', 'Zoom'])

/** Only what decides whether a layer shows; the language, the users and the creating program it names stay behind. */
function neutralUsage(layer: PDFDict): PDFDict | undefined {
  const usage = layer.lookup(key('Usage')), kept = layer.context.obj({})
  if (!(usage instanceof PDFDict)) return undefined
  for (const [category, state] of USAGE_STATES) {
    const entry = usage.lookup(key(category)), value = entry instanceof PDFDict ? nameOf(entry.lookup(key(state))) : undefined
    if (value === 'ON' || value === 'OFF') kept.set(key(category), layer.context.obj({ [state]: value }))
  }
  const zoom = usage.lookup(key('Zoom')), range = layer.context.obj({})
  if (zoom instanceof PDFDict) for (const limit of ['min', 'max']) { const value = zoom.lookup(key(limit)); if (value instanceof PDFNumber) range.set(key(limit), PDFNumber.of(value.asNumber())) }
  if (range.keys().length) kept.set(key('Zoom'), range)
  return kept.keys().length ? kept : undefined
}
/** A visibility expression: operators, layers and expressions, nothing else. */
function neutralExpression(doc: PDFDocument, value: PDFObject | undefined, budget = { left: MAX_EXPRESSION }, depth = 0): PDFArray | undefined {
  const array = doc.context.lookup(value)
  if (!(array instanceof PDFArray) || depth > MAX_DEPTH || (budget.left -= array.size()) < 0) return undefined
  const result = doc.context.obj([])
  for (const item of array.asArray()) {
    if (item instanceof PDFName) { if (['And', 'Or', 'Not'].includes(item.decodeText())) result.push(item) }
    else if (doc.context.lookup(item) instanceof PDFArray) { const nested = neutralExpression(doc, item, budget, depth + 1); if (nested) result.push(nested) }
    else if (item instanceof PDFRef) result.push(item)
  }
  return result
}
function replaceEntries(dict: PDFDict, entries: Record<string, PDFObject | undefined>) {
  for (const name of dict.keys()) dict.delete(name)
  for (const [name, value] of Object.entries(entries)) if (value) dict.set(key(name), value)
}
/** Every dictionary of the file; `done`: nothing below this one matters. */
function visitDicts(doc: PDFDocument, done: (dict: PDFDict) => boolean) {
  const visit = (value: PDFObject, depth = 0) => {
    if (depth > MAX_DEPTH) return
    if (value instanceof PDFStream) visit(value.dict, depth)
    else if (value instanceof PDFArray) { for (const item of value.asArray()) if (!(item instanceof PDFRef)) visit(item, depth + 1) }
    else if (value instanceof PDFDict && !done(value)) for (const item of value.values()) if (!(item instanceof PDFRef)) visit(item, depth + 1)
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) visit(object)
}
function neutralize(doc: PDFDocument, layers: ReadonlySet<PDFObject | undefined>) {
  visitDicts(doc, value => {
    const type = nameOf(value.lookup(key('Type')))
    if (type === 'OCG' || layers.has(value)) {
      const intents = intentsOf(value).filter(intent => ['View', 'Design', 'All'].includes(intent))
      replaceEntries(value, { Type: key('OCG'), Name: PDFString.of('#'), Intent: doc.context.obj((intents.length ? intents : ['Design']).map(key)), Usage: neutralUsage(value) })
    } else if (type === 'OCMD') {
      const policy = value.lookup(key('P'))
      replaceEntries(value, { Type: key('OCMD'), OCGs: value.get(key('OCGs')), P: ['AllOn', 'AnyOn', 'AnyOff', 'AllOff'].includes(nameOf(policy) ?? '') ? policy : undefined, VE: neutralExpression(doc, value.get(key('VE'))) })
    } else return false
    return true
  })
}

/** Whether the layer is off on screen, on paper or at some zoom, by what it says about itself. */
function hiddenByUsage(layer: PDFDict): boolean {
  const usage = neutralUsage(layer)
  return !!usage && (usage.has(key('Zoom')) || USAGE_STATES.some(([category, state]) => nameOf(usage.lookupMaybe(key(category), PDFDict)?.lookup(key(state))) === 'OFF'))
}
/** A condition that may hide its content although every layer is on. What cannot be read counts. */
function hidesWhenOn(doc: PDFDocument, membership: PDFDict): boolean {
  if (['AnyOff', 'AllOff'].includes(nameOf(membership.lookup(key('P'))) ?? '')) return true
  const expression = membership.get(key('VE'))
  return !!expression && (neutralExpression(doc, expression)?.toString().includes('/Not') ?? true)
}

/** How many layers and conditions may hide content: on screen, when printed or in another program. In doubt it counts. */
export function hiddenLayers(doc: PDFDocument): number {
  let conditions = 0
  visitDicts(doc, dict => {
    const membership = nameOf(dict.lookup(key('Type'))) === 'OCMD'
    if (membership && hidesWhenOn(doc, dict)) conditions++
    return membership
  })
  const config = configOf(doc), on = new Set(listOf(config, 'ON')), off = new Set(listOf(config, 'OFF')), start = nameOf(config?.lookup(key('BaseState'))) !== 'OFF'
  return conditions + layersOf(doc).filter(ref => off.has(ref) || (!start && !on.has(ref)) || hiddenByUsage(doc.context.lookup(ref, PDFDict))).length
}

/**
 * Before pages are copied out of `doc`. Files may count different intents, the rebuilt one counts /View: a layer that had a
 * say keeps it. `secure`: names and notes on the layers go, they could say what was blacked out; „#1“ is no word a redaction looks for.
 */
export function prepareLayers(doc: PDFDocument, secure: boolean): void {
  const counted = new Set(intentsOf(configOf(doc))), layers = layersOf(doc).map(ref => doc.context.lookup(ref, PDFDict))
  for (const layer of layers) {
    const intents = intentsOf(layer), counts = counted.has('All') || intents.some(intent => intent === 'All' || counted.has(intent))
    if (counts !== intents.some(intent => intent === 'All' || intent === 'View')) layer.set(key('Intent'), key(counts ? 'View' : 'Design'))
  }
  if (secure) neutralize(doc, new Set(layers))
}

/** The panel's tree with only the carried layers. What stood below a layer that went moves up; a heading stays with its layers. */
function orderOf(doc: PDFDocument, value: PDFObject | undefined, mapped: ReadonlyMap<PDFObject, PDFRef>, output: PDFDocument, headings: boolean, seen = new Set<PDFObject>()): PDFObject[] {
  const array = doc.context.lookup(value), items: PDFObject[] = []
  if (!(array instanceof PDFArray) || seen.has(array) || seen.size > MAX_ORDER) return items
  const top = !seen.size
  seen.add(array)
  let parent = false
  array.asArray().forEach((item, index) => {
    const layer = mapped.get(item), object = doc.context.lookup(item)
    if (layer) { items.push(layer); parent = true; return }
    if (isText(object) && index === 0 && !top) return
    if (object instanceof PDFArray) {
      const nested = orderOf(doc, object, mapped, output, headings, seen), title = object.size() ? object.lookup(0) : undefined
      if (nested.length) {
        if (headings && isText(title)) items.push(output.context.obj([title.clone(), ...nested]))
        else if (headings && parent) items.push(output.context.obj(nested))
        else items.push(...nested)
      }
    }
    parent = false
  })
  return items
}

/** After the pages were copied: writes /OCProperties for the layers they brought along, over all `sources`. */
export function carryLayers(sources: readonly { doc: PDFDocument; copier: PDFObjectCopier }[], output: PDFDocument, secure: boolean): void {
  const all: PDFRef[] = [], off: PDFRef[] = [], order: PDFObject[] = [], locked: PDFRef[] = [], choices: PDFObject[] = [], events: PDFObject[] = []
  const configs: PDFDict[] = []
  for (const { doc, copier } of sources) {
    const config = configOf(doc)
    // What the copier has carried is what the pages, their annotations and fields refer to.
    const traversed = (copier as unknown as { traversedObjects: ReadonlyMap<PDFObject, PDFObject> }).traversedObjects
    const mapped = new Map(layersOf(doc).flatMap(ref => { const target = traversed.get(ref); return target instanceof PDFRef ? [[ref as PDFObject, target] as const] : [] }))
    if (!config || !mapped.size) continue
    configs.push(config)
    const carried = (dict: PDFDict, name: string) => listOf(dict, name).flatMap(ref => mapped.get(ref) ?? [])
    const on = new Set(listOf(config, 'ON')), hidden = new Set(listOf(config, 'OFF')), start = nameOf(config.lookup(key('BaseState'))) !== 'OFF'
    for (const [ref, target] of mapped) {
      all.push(target)
      if (hidden.has(ref) || (!start && !on.has(ref))) off.push(target)
    }
    order.push(...orderOf(doc, config.get(key('Order')), mapped, output, !secure))
    locked.push(...carried(config, 'Locked'))
    for (const group of listOf(config, 'RBGroups')) {
      const list = doc.context.lookup(group), members = list instanceof PDFArray ? list.asArray().flatMap(ref => mapped.get(ref) ?? []) : []
      if (members.length > 1) choices.push(output.context.obj(members))
    }
    for (const item of listOf(config, 'AS')) {
      const usage = doc.context.lookup(item)
      if (!(usage instanceof PDFDict)) continue
      const event = nameOf(usage.lookup(key('Event'))), layers = carried(usage, 'OCGs')
      const categories = listOf(usage, 'Category').map(value => nameOf(doc.context.lookup(value))).filter((name): name is string => name !== undefined && (!secure || USAGE_CATEGORIES.has(name)))
      if (layers.length && categories.length && event && ['View', 'Print', 'Export'].includes(event))
        events.push(output.context.obj({ Event: event, Category: categories.map(key), OCGs: layers }))
    }
  }
  if (!all.length) return
  if (secure) all.forEach((ref, index) => output.context.lookup(ref, PDFDict).set(key('Name'), PDFString.of(`#${index + 1}`)))
  const config = output.context.obj({ Order: order })
  if (off.length) config.set(key('OFF'), output.context.obj(off))
  if (locked.length) config.set(key('Locked'), output.context.obj(locked))
  if (choices.length) config.set(key('RBGroups'), output.context.obj(choices))
  if (events.length) config.set(key('AS'), output.context.obj(events))
  const mode = configs.length === 1 ? nameOf(configs[0].lookup(key('ListMode'))) : undefined
  if (mode === 'AllPages' || mode === 'VisiblePages') config.set(key('ListMode'), key(mode))
  output.catalog.set(key('OCProperties'), output.context.obj({ OCGs: all, D: config }))
}
