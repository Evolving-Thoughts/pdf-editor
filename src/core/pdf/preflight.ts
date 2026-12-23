// Core module: read-only document check before export (T17). It reports what a
// PDF contains and what an operation does to it. "unknown" never reads as safe,
// and a finding is not a security or conformance statement.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFStream, type PDFObject } from 'pdf-lib'
import { isField, isTextbox, type Overlay, type Textbox } from '../model'
import { embedOverlayFont, unsupportedCharacters } from './exportPdf'
import { keepsPageTree, tagsSurvive } from './pageOperations'
import { carriesCertification } from './permissions'
import { hiddenLayers } from './optionalContent'
import { applyMetadata, hasMetadataEdit } from './metadata'
import { isSecure, type DocumentSnapshot } from './documentOutput'
import { checkAppliedRedactions, type AppliedCheck } from './redactionPipeline'
import { msg, type Msg } from '../../i18n'

export type StructureKind = 'signature' | 'activeContent' | 'attachments' | 'xfa' | 'forms' | 'outline' | 'tags' | 'hiddenLayers'
type StructureState = 'none' | 'present' | 'unknown'
export interface StructureFinding { kind: StructureKind; state: StructureState; count: number }
type Decision = 'ok' | 'confirm' | 'reject'
/** `message` in everyday words; `more`: what it is technically, for „Mehr dazu“ (T26.14). Both cross the worker as plain objects. */
export interface Assessment { kind: StructureKind; state: StructureState; decision: Decision; message: Msg; more?: Msg }
export interface TextIssue { overlayId: string; pageIndex: number; characters: string[]; font: string; excerpt: string }
export interface PreflightReport {
  rebuilt: boolean
  assessments: Assessment[]
  textIssues: TextIssue[]
  /** A decision about document info removes the whole XMP packet, not only the chosen fields. */
  xmpDropped: boolean
  /** The verifier of the redaction on the pages as they are now; absent without redacted pages. */
  redaction?: AppliedCheck | null
  /** A redacted export leaves out bookmarks and link targets (they could name what was blacked out): whether the document as
   *  opened had any, so the export result can say so (Claude review 3). */
  navigationDropped?: { outline: boolean; links: boolean }
}

const key = PDFName.of
const WALK_LIMIT = 50_000
const ACTIVE_ACTIONS = new Set(['/JavaScript', '/Launch', '/SubmitForm', '/ImportData', '/Rendition', '/Sound', '/Movie'])
const ACTIVE_ANNOTATIONS = new Set(['/Screen', '/Movie', '/Sound', '/RichMedia', '/3D'])

function dict(doc: PDFDocument, value: PDFObject | undefined): PDFDict | undefined {
  const object = value instanceof PDFRef ? doc.context.lookup(value) : value
  if (object instanceof PDFDict) return object
  return object instanceof PDFStream ? object.dict : undefined
}
function array(doc: PDFDocument, value: PDFObject | undefined): PDFArray | undefined {
  const object = value instanceof PDFRef ? doc.context.lookup(value) : value
  return object instanceof PDFArray ? object : undefined
}
function items(doc: PDFDocument, value: PDFObject | undefined): PDFObject[] {
  const list = array(doc, value)
  return list ? Array.from({ length: list.size() }, (_, index) => list.get(index)) : []
}

/** Name trees hold pairs in /Names and child nodes in /Kids. */
function nameTreeSize(doc: PDFDocument, root: PDFDict | undefined): number {
  let size = 0
  const seen = new Set<PDFDict>(), pending = root ? [root] : []
  while (pending.length) {
    const node = pending.pop()!
    if (seen.has(node)) continue
    if (seen.size > WALK_LIMIT) throw new Error('Name tree too large')
    seen.add(node)
    size += Math.floor(items(doc, node.get(key('Names'))).length / 2)
    for (const child of items(doc, node.get(key('Kids')))) {
      const next = dict(doc, child)
      if (next) pending.push(next)
    }
  }
  return size
}

function isActiveAction(doc: PDFDocument, value: PDFObject | undefined): boolean {
  const action = dict(doc, value)
  return !!action && ACTIVE_ACTIONS.has(action.get(key('S'))?.toString() ?? '')
}
function hasActiveTriggers(doc: PDFDocument, owner: PDFDict): boolean {
  if (isActiveAction(doc, owner.get(key('A')))) return true
  const triggers = dict(doc, owner.get(key('AA')))
  return !!triggers && [...triggers.values()].some(action => isActiveAction(doc, action))
}

/** A field's kind, its own or its parent's. */
export function fieldKind(doc: PDFDocument, field: PDFDict): string | undefined {
  let at: PDFDict | undefined = field
  for (let depth = 0; at && depth < 64; depth++) {
    const kind = doc.context.lookup(at.get(key('FT')))
    if (kind) return kind.toString()
    at = dict(doc, at.get(key('Parent')))
  }
  return undefined
}

export function allFields(doc: PDFDocument, form: PDFDict | undefined): PDFDict[] {
  const seen = new Set<PDFDict>(), pending = items(doc, form?.get(key('Fields'))).map(field => dict(doc, field))
  while (pending.length) {
    const field = pending.pop()
    if (!field || seen.has(field)) continue
    if (seen.size > WALK_LIMIT) throw new Error('Form too large')
    seen.add(field)
    for (const child of items(doc, field.get(key('Kids')))) pending.push(dict(doc, child))
  }
  return [...seen]
}

function annotations(doc: PDFDocument): PDFDict[] {
  return doc.getPages().flatMap(page => items(doc, page.node.get(key('Annots'))).flatMap(annotation => {
    const value = dict(doc, annotation)
    return value ? [value] : []
  }))
}

function count(kind: StructureKind, measure: () => number): StructureFinding {
  try {
    const size = measure()
    return { kind, state: size > 0 ? 'present' : 'none', count: size }
  } catch {
    return { kind, state: 'unknown', count: 0 }
  }
}

function unknownFindings(): StructureFinding[] {
  return (['signature', 'activeContent', 'attachments', 'xfa', 'forms', 'outline', 'tags'] as const)
    .map(kind => ({ kind, state: 'unknown', count: 0 }))
}

/** Asked only for a redacted export: what a switched-off layer holds next to the areas stays in the file, unseen. */
async function inspectHiddenLayers(bytes: Uint8Array): Promise<StructureFinding> {
  try {
    const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false, throwOnInvalidObject: false })
    return count('hiddenLayers', () => hiddenLayers(doc))
  } catch { return { kind: 'hiddenLayers', state: 'unknown', count: 0 } }
}

/** One finding per kind. A part that cannot be read stays unknown; it never counts as absent. */
export async function inspectStructures(bytes: Uint8Array): Promise<StructureFinding[]> {
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false, throwOnInvalidObject: false })
  } catch {
    return unknownFindings()
  }
  const catalog = doc.catalog
  const form = () => dict(doc, catalog.get(key('AcroForm')))
  const names = () => dict(doc, catalog.get(key('Names')))
  const fields = () => allFields(doc, form())
  return [
    count('signature', () => fields().filter(field => fieldKind(doc, field) === '/Sig' && field.has(key('V'))).length + (carriesCertification(doc) ? 1 : 0)),
    count('activeContent', () => {
      const tree = nameTreeSize(doc, dict(doc, dict(doc, catalog.get(key('Names')))?.get(key('JavaScript'))))
      const open = isActiveAction(doc, catalog.get(key('OpenAction'))) ? 1 : 0
      const fieldTriggers = fields().filter(field => hasActiveTriggers(doc, field)).length
      const annotationTriggers = annotations(doc).filter(annotation =>
        ACTIVE_ANNOTATIONS.has(annotation.get(key('Subtype'))?.toString() ?? '') || hasActiveTriggers(doc, annotation)).length
      const pageTriggers = doc.getPages().filter(page => hasActiveTriggers(doc, page.node)).length
      return tree + open + fieldTriggers + annotationTriggers + pageTriggers + (dict(doc, catalog.get(key('AA'))) ? 1 : 0)
    }),
    count('attachments', () => nameTreeSize(doc, dict(doc, names()?.get(key('EmbeddedFiles')))) + items(doc, catalog.get(key('AF'))).length
      + annotations(doc).filter(annotation => annotation.get(key('Subtype'))?.toString() === '/FileAttachment').length),
    count('xfa', () => (form()?.has(key('XFA')) ? 1 : 0)),
    count('forms', () => fields().filter(field => field.has(key('FT'))).length),
    count('outline', () => {
      const root = dict(doc, catalog.get(key('Outlines')))
      if (!root?.has(key('First'))) return 0
      const total = root.get(key('Count'))
      const value = total instanceof PDFRef ? doc.context.lookup(total) : total
      return value instanceof PDFNumber ? Math.max(1, Math.abs(value.asNumber())) : 1
    }),
    count('tags', () => (dict(doc, catalog.get(key('StructTreeRoot'))) ? 1 : 0)),
  ]
}

/** What exporting does to one structure. Rebuilt documents get a new page tree (T7),
 * so structures that hang off the old catalog do not arrive unless the code copies them. */
export function assessExport(finding: StructureFinding, rebuilt: boolean, kept: { outline?: boolean; tags?: boolean } = {}): Assessment {
  const kind = finding.kind
  const assessed = (decision: Decision, message: Msg): Assessment =>
    ({ kind, state: finding.state, decision, message, ...(decision === 'ok' ? {} : { more: msg('export.check.about', kind) }) })
  if (finding.state === 'unknown') return assessed('confirm', msg('export.check.unknown', kind))
  if (finding.state === 'none') return assessed('ok', msg('export.check.none', kind))
  switch (kind) {
    case 'signature':
      return assessed('confirm', msg('export.check.signature'))
    case 'xfa':
      return rebuilt ? assessed('reject', msg('export.check.xfaRejected')) : assessed('confirm', msg('export.check.xfa'))
    case 'hiddenLayers':
      return assessed('confirm', msg('export.check.hiddenLayers'))
    case 'forms':
      return assessed('ok', msg('export.check.formsKept'))
    case 'activeContent':
      return rebuilt ? assessed('confirm', msg('export.check.activeDropped')) : assessed('ok', msg('export.check.activeKept'))
    case 'outline':
      if (rebuilt && kept.outline) return assessed('ok', msg('export.check.outlineKeptWhere'))
      return rebuilt ? assessed('confirm', msg('export.check.outlineLost')) : assessed('ok', msg('export.check.outlineKept'))
    case 'tags':
      if (rebuilt && !kept.tags) return assessed('confirm', msg('export.check.tagsLost'))
      return assessed('ok', msg('export.check.tagsKept'))
    default:
      return rebuilt ? assessed('confirm', msg('export.check.lost', kind)) : assessed('ok', msg('export.check.kept', kind))
  }
}

/** Combines sources: the worst state of each kind decides. */
function mergeFindings(reports: StructureFinding[][]): StructureFinding[] {
  const rank: Record<StructureState, number> = { none: 0, present: 1, unknown: 2 }
  const merged = new Map<StructureKind, StructureFinding>()
  for (const finding of reports.flat()) {
    const current = merged.get(finding.kind)
    if (!current || rank[finding.state] > rank[current.state]) merged.set(finding.kind, { ...finding, count: finding.count + (current?.count ?? 0) })
    else current.count += finding.count
  }
  return [...merged.values()]
}

const excerptOf = (text: string, character: string) => {
  const at = text.indexOf(character), start = Math.max(0, at - 12)
  return `${start ? '…' : ''}${text.slice(start, at + character.length + 12).replace(/\s+/g, ' ')}${at + character.length + 12 < text.length ? '…' : ''}`
}

/** Uses the same font selection as the export, so the check cannot disagree with it. */
export async function findTextIssues(overlays: Overlay[], pages: readonly { id: string }[]): Promise<TextIssue[]> {
  const doc = await PDFDocument.create(), fonts = new Map(), issues: TextIssue[] = []
  for (const overlay of overlays.filter(isTextbox) as Textbox[]) {
    if (!overlay.text.trim()) continue
    const font = await embedOverlayFont(doc, overlay, fonts)
    const characters = unsupportedCharacters(font, overlay.text)
    if (characters.length) issues.push({ overlayId: overlay.id, pageIndex: pages.findIndex(page => page.id === overlay.pageId), characters, font: font.name, excerpt: excerptOf(overlay.text, characters[0]) })
  }
  return issues
}

/** Bookmarks and links that go somewhere, in the given files; a file that cannot be read counts as having none. */
async function navigationIn(files: readonly Uint8Array[]): Promise<{ outline: boolean; links: boolean }> {
  const found = { outline: false, links: false }
  for (const bytes of files) {
    try {
      const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false, throwOnInvalidObject: false })
      if (dict(doc, doc.catalog.get(key('Outlines')))?.has(key('First'))) found.outline = true
      if (annotations(doc).some(item => item.get(key('Subtype'))?.toString() === '/Link' && (item.has(key('A')) || item.has(key('Dest'))))) found.links = true
    } catch { /* nothing to say about it */ }
  }
  return found
}

export async function preflightExport({ original, state }: DocumentSnapshot): Promise<PreflightReport> {
  const { overlays, metadata } = state, pages = state.pages ?? [], sources = state.pageSources ?? [], secure = isSecure(state)
  const rebuilt = !await keepsPageTree(original, pages, secure)
  const used = new Set(pages.map(page => page.sourceId))
  const inputs = [...(used.has('original') ? [original] : []), ...sources.filter(source => used.has(source.id)).map(source => new Uint8Array(source.bytes))]
  // Fields placed in the app (T39.4) become form fields of the export as well.
  const added = overlays.filter(isField).filter(field => pages.some(page => page.id === field.pageId)).length
  const findings = mergeFindings(await Promise.all([...inputs.map(inspectStructures), ...(secure ? inputs.map(async bytes => [await inspectHiddenLayers(bytes)]) : [])])).map(finding =>
    finding.kind === 'forms' && added && finding.state !== 'unknown' ? { ...finding, state: 'present' as const, count: finding.count + added } : finding)
  const kept = { outline: !secure, tags: await tagsSurvive(original, sources, pages, secure) }
  // A rebuilt document has no packet that could go.
  const xmpDropped = !rebuilt && hasMetadataEdit(metadata) && (await applyMetadata(original, metadata!)).xmpRemoved
  const navigation = secure ? await navigationIn([original, ...sources.map(source => new Uint8Array(source.bytes))]) : undefined
  return { rebuilt, assessments: findings.map(finding => assessExport(finding, rebuilt, kept)), textIssues: await findTextIssues(overlays, pages), xmpDropped, redaction: await checkAppliedRedactions({ original, state }),
    ...(navigation && (navigation.outline || navigation.links) ? { navigationDropped: navigation } : {}) }
}

export const CHECK_INCOMPLETE = msg('export.check.incomplete')
export const rejection = (report: PreflightReport) => report.assessments.find(item => item.decision === 'reject')

