// Core module: the precise redaction from the pending areas to a verified result
// (T26.4, docs/t26-precise-redaction-and-fixes.md Teil A). The heavy steps run in the
// export worker (`env.compose`, `env.finish`); page images and the pdf.js text check
// come from `env.open`. Nothing touches the live store: the caller publishes the
// result only if the document is still the same (RedactionRun).
import { createId, type EditorState, type Textbox } from '../model'
import { pageSize, type DocumentPage, type PageRedaction, type PageSource } from '../pages'
import type { Redaction } from '../redactions'
import type { SearchFragment } from '../search'
import { canaryTexts, textInAreas } from '../redaction/areaText'
import { initialsLeaks, whole, widenLeaks } from '../initialsCheck'
import { glyphCover, markArea, pageGlyphs, type GlyphBox } from '../textCover'
import { wordUnits } from '../initials'
import { UNNAMED_FONT, type FontCleanFailure } from '../redaction/fontClean'
import type { PagePlan, RemovalArea } from '../redaction/remove'
import type { RedactionStep } from '../redactionRun'
import { snapshotDocument, type DocumentSnapshot } from './documentOutput'
import { reframeArea } from '../sourceText/pageBounds'
import type { RasterizedPage } from './loadPdf'
import type { Replacement } from './pageText'
import type { ComposedRedaction, FinishInput, FinishOutput, RasterRow } from './redactionPipeline'
import type { Residue } from '../redaction/types'
import { MessageError, msg, type Msg } from '../../i18n'

/** pdf.js on a composed file: text geometry, page images, replacement starts. Page indices from 0. */
export interface RedactionView {
  /** `asMeasured`: only as pdf.js measures it, without the glyphs drawn. */
  text(pageIndex: number, asMeasured?: boolean): Promise<SearchFragment[]>
  size(pageIndex: number): Promise<{ width: number; height: number }>
  rasterize(pageIndex: number, marks: Redaction[]): Promise<RasterizedPage>
  suggest(pageIndex: number, marks: Redaction[]): Promise<Replacement[]>
  destroy(): Promise<void>
}
export interface RedactionEnv {
  compose(snapshot: DocumentSnapshot): Promise<ComposedRedaction>
  finish(input: FinishInput): Promise<FinishOutput>
  open(bytes: Uint8Array): Promise<RedactionView>
}

export interface PreparedRedaction {
  /** The whole document after the redaction: precise pages, page images, fonts cleaned. */
  source: PageSource
  /** Every page, now from `source`; redacted pages carry how and where. */
  replacements: DocumentPage[]
  /** Empty replacement textboxes for white areas. */
  newText: Textbox[]
  /** One plan per redacted page, in page order. */
  plans: PagePlan[]
  /** Pages that become an image and carry form fields: those can no longer be filled in. */
  withFields: string[]
  /** Additions drawn into the pages because they reach into an area; all others stay additions. */
  burned: string[]
  /** The areas as applied: the pending ones, or more where words were made whole (Review A, Codex 4). Which fields and
   *  comments go, and what the confirmation says, follows these (Review Codex r2 2). */
  marks: Redaction[]
  /** Redacted words are still in hints (tooltips, names) of kept fields: `source` is the file without these hints, `kept` the same file
   *  with them. The person chooses before anything is applied (`publishable`). */
  hints?: { words: string[]; texts: string[]; names: string[]; fields: number; pages: number[]; kept: ArrayBuffer }
}

export const VERIFICATION_FAILED = msg('export.verificationFailed')

/** A field or comment that still holds a redacted word, with its places as areas of its page (as `Redaction`). */
export interface PlacedResidue {
  kind: Residue['kind']
  /** A field's full name or a comment's kind. */
  name: string
  places: { pageId: string; pageNumber: number; x: number; y: number; width: number; height: number }[]
}
/** The verifier found the redacted words only in fields or comments it can name (Claude review 3): nothing is applied, as with
 *  any finding, but the message says where they are and the confirmation offers to redact them too. */
export class ResidueError extends MessageError {
  readonly residues: readonly PlacedResidue[]
  constructor(residues: readonly PlacedResidue[]) {
    super(msg('export.residueOutside', residues.map(r => ({ kind: r.kind, name: r.name, pages: [...new Set(r.places.map(p => p.pageNumber))] }))))
    this.residues = residues
  }
}
const placed = (residues: readonly Residue[], pages: readonly DocumentPage[]): PlacedResidue[] => residues.map(residue => ({
  kind: residue.kind,
  name: residue.kind === 'field' ? residue.name : residue.subtype,
  places: residue.places.map(({ pageIndex, ...area }) => ({ pageId: pages[pageIndex].id, pageNumber: pageIndex + 1, ...area })),
}))

/** R34: fonts that cannot be cleaned, named with their pages; nothing is applied. */
export function fontFailureMessage(failures: readonly FontCleanFailure[]): Msg {
  const pages = (indices: readonly number[]) => indices.map(index => index + 1)
  const content = failures.filter(f => f.font === 'Inhalt'), fonts = failures.filter(f => f.font !== 'Inhalt')
  return msg('export.fontsFailed', fonts.map(f => ({ name: f.font === UNNAMED_FONT ? null : f.font.replace(/^[A-Z]{6}\+/, ''), pages: pages(f.pageIndices) })), content.map(f => pages(f.pageIndices)))
}

type Frame = PageRedaction['frame']
/**
 * The page's redaction after this run. The new areas are in the frame the page has now (`current`);
 * areas of an earlier run were stored in the frame of that run and are mapped into it first, so all
 * areas share one frame. A page image is the page as shown now, so `current` coordinates stay valid in `frame`.
 */
function pageRedaction(before: PageRedaction | undefined, plan: PagePlan, areas: readonly RemovalArea[], current: Frame, frame: Frame): PageRedaction {
  const raster = plan.kind === 'raster' || before?.as === 'raster'
  return {
    as: raster ? 'raster' : 'precise',
    ...(plan.kind === 'raster' ? { reason: plan.reason } : before?.reason ? { reason: before.reason } : {}),
    areas: [...(before?.areas ?? []).map(area => reframeArea(area, before!.frame, current)), ...areas.map(({ x, y, width, height, fill }) => ({ x, y, width, height, fill }))],
    frame,
  }
}

const overBox = (area: RemovalArea, quad: SearchFragment['quad'], height: number) => {
  const xs = quad.map(p => p.x), ys = quad.map(p => height - p.y)
  return area.x < Math.max(...xs) && area.x + area.width > Math.min(...xs) && area.y < Math.max(...ys) && area.y + area.height > Math.min(...ys)
}

/** `widened`: the run again after words that showed more than their initials were made whole (Review A); once only. */
export async function prepareRedaction(original: Uint8Array, state: EditorState, env: RedactionEnv, onStep?: (step: RedactionStep) => void, widened = false): Promise<PreparedRedaction> {
  const snapshot = snapshotDocument(original, state), pages = snapshot.state.pages ?? [], marks = snapshot.state.redactions ?? []
  onStep?.('reading')
  const composed = await env.compose(snapshot)
  const areasOn = (index: number) => composed.areas.filter(a => a.pageIndex === index)
  const marksOn = (index: number) => marks.filter(m => m.pageId === pages[index].id)
  /** The areas as the person sees them. The remover may have shortened one to its line (`composed.areas`); what pdf.js reads is
   *  judged by these, so a glyph the remover took for another line's by mistake is still found. */
  const askedOn = (index: number): RemovalArea[] => marksOn(index).map(({ x, y, width, height, fill }) => ({ pageIndex: index, x, y, width, height, fill }))
  const affected = [...new Set(composed.areas.map(a => a.pageIndex))].sort((a, b) => a - b)
  /** Every page with a plan: the affected ones and those that become an image for the sake of another. */
  const planned = () => pages.flatMap((page, index) => plans.has(page.id) ? [index] : [])
  const plans = new Map(composed.plans.map(plan => [plan.pageId, plan]))
  const planOf = (index: number) => plans.get(pages[index].id)!
  const view = await env.open(composed.composite)
  const images = new Map<number, RasterizedPage>()
  try {
    // Read before anything is removed; text that stays visible elsewhere is no canary.
    const read = await Promise.all(pages.map(async (_, index) => ({ fragments: await view.text(index), size: await view.size(index) })))
    const canaries = canaryTexts(read.map(({ fragments, size }, index) => ({ fragments, height: size.height, areas: askedOn(index) })))
    const doubted = read.map(({ fragments }) => fragments.filter(fragment => fragment.unplaced).map(fragment => fragment.quad))
    const initialsOn = (index: number) => marksOn(index).filter(mark => mark.keep === 'initials')
    const wordsBefore = new Map(affected.filter(index => initialsOn(index).length).map(index => [index, pageGlyphs(read[index].fragments, read[index].size)]))
    for (let round = 0; ; round++) {
      const rasterPages = planned().filter(index => planOf(index).kind === 'raster'), rasters: RasterRow[] = [], replacements: { index: number; at: Replacement }[] = []
      // A page image cannot be read again, so the estimated boundary after an initial is not checked there (Review Codex 4):
      // such words are redacted whole before painting. Each run has fewer initials areas, so this ends.
      const guessed = rasterPages.filter(index => initialsOn(index).length)
      if (guessed.length) return prepareRedaction(original, { ...state, redactions: wholeWords(marks, guessed.map(index => ({ index, pageId: pages[index].id, ...read[index] }))) }, env, onStep, widened)
      if (rasterPages.length) onStep?.('images')
      for (const index of rasterPages) {
        if (areasOn(index).length && !marksOn(index).length) throw new MessageError(msg('pages.badRedactionArea'))
        const image = images.get(index) ?? await view.rasterize(index, marksOn(index))
        images.set(index, image)
        rasters.push({ pageIndex: index, png: image.png })
        replacements.push(...image.replacements.map(at => ({ index, at })))
      }
      onStep?.('checking')
      const finished = await env.finish({ removed: composed.removed, pages, rasters, areas: composed.areas, canaries, vanish: composed.vanish })
      if (finished.kind === 'fonts') throw new MessageError(fontFailureMessage(finished.failures))
      if (finished.kind === 'shared') {
        // A page that becomes an image takes its objects along; the pages that draw them follow, each once.
        const following = finished.pageIndices.filter(index => plans.get(pages[index].id)?.kind !== 'raster')
        if (!following.length) throw new MessageError(msg('export.sharedObjects'))
        for (const index of following) plans.set(pages[index].id, { kind: 'raster', pageId: pages[index].id, reason: 'shared-object' })
        round--
        continue
      }
      const failing = new Set<number>()
      let anywhere = false
      for (const finding of finished.findings) { if ('pageIndex' in finding) failing.add(finding.pageIndex); else anywhere = true }
      // pdf.js reads the finished pages anew: no text element with a box in an area.
      const result = await env.open(finished.bytes)
      const leaks: { pageId: string; size: { width: number; height: number }; units: GlyphBox[][] }[] = []
      try {
        for (const index of affected) {
          const fragments = await result.text(index), size = await result.size(index)
          if (textInAreas({ fragments, height: size.height, areas: askedOn(index) }).length) failing.add(index)
          // Text whose drawn place was not found gave its area by pdf.js's measure, which may be off: what is left there is looked
          // for by the same measure, or it would be seen beside the area and pass. Text that lost its place only now is not trusted.
          const doubtful = askedOn(index).filter(area => doubted[index].some(quad => overBox(area, quad, size.height)))
          if (doubtful.length && textInAreas({ fragments: await result.text(index, true), height: size.height, areas: doubtful }).length) failing.add(index)
          if (planOf(index).kind === 'precise' && !doubted[index].length && fragments.some(fragment => fragment.unplaced)) failing.add(index)
          // Initials kept on purpose: the word must show nothing but them, wherever the boundary was estimated (Review A).
          const before = wordsBefore.get(index)
          if (!before || planOf(index).kind !== 'precise') continue
          const units = initialsLeaks(before, pageGlyphs(fragments, size), initialsOn(index).map(mark => markArea(mark, size.height)))
          if (units.length) leaks.push({ pageId: pages[index].id, size, units })
        }
      } finally { await result.destroy() }
      if (leaks.length && !failing.size && !anywhere) {
        if (widened) throw new MessageError(VERIFICATION_FAILED)
        return prepareRedaction(original, { ...state, redactions: widenLeaks(marks, leaks) }, env, onStep, true)
      }
      if (!failing.size && !anywhere) {
        for (const index of affected) if (planOf(index).kind === 'precise' && marksOn(index).some(m => m.fill === 'white'))
          replacements.push(...(await view.suggest(index, marksOn(index))).map(at => ({ index, at })))
        {
          const { hints } = finished, prepared = assemble(pages, plans, planned(), areasOn, finished.bytes, replacements, composed.burned, marks, composed.fieldPages)
          return hints ? { ...prepared, hints: { words: hints.words, texts: hints.texts, names: hints.names, fields: hints.fields, pages: hints.pageIndices.map(index => index + 1), kept: hints.bytes.slice().buffer as ArrayBuffer } } : prepared
        }
      }
      // Words left only in fields or comments the verifier names: an image of a redacted page cannot take them away when
      // they lie on other pages, so the run ends here and says where they are.
      const residues = finished.residues && !failing.size ? placed(finished.residues, pages) : undefined
      if (residues && finished.residues!.every(r => r.places.every(p => !affected.includes(p.pageIndex)))) throw new ResidueError(residues)
      // A failing page falls back to its image once; anything else fails the whole run.
      const precise = affected.filter(index => planOf(index).kind === 'precise')
      const switching = anywhere ? precise : precise.filter(index => failing.has(index))
      // Areas the remover shortened there are first taken as they stand: more goes, but the page need not become an image.
      // First only on pages a finding names, so the lines around the areas of the others stay.
      const shortened = switching.filter(index => marksOn(index).some(m => m.origin === 'text' && !m.adjusted) && areasOn(index).some((area, n) => area.height !== askedOn(index)[n].height || area.width !== askedOn(index)[n].width)), named = shortened.filter(index => failing.has(index))
      const again = new Set((named.length ? named : shortened).map(index => pages[index].id))
      if (again.size) return prepareRedaction(original, { ...state, redactions: marks.map(m => again.has(m.pageId) ? { ...m, adjusted: true } : m) }, env, onStep, widened)
      const stuck = [...failing].some(index => !precise.includes(index))
      if (round > 0 || stuck || !switching.length) throw residues ? new ResidueError(residues) : new MessageError(VERIFICATION_FAILED)
      for (const index of switching) plans.set(pages[index].id, { kind: 'raster', pageId: pages[index].id, reason: 'verification-failed' })
    }
  } finally { await view.destroy() }
}

/** The marks with every word an initials area touches on these pages redacted whole, and no initials kept there; never less area. */
function wholeWords(marks: readonly Redaction[], onPages: readonly { pageId: string; fragments: SearchFragment[]; size: { width: number; height: number } }[]): Redaction[] {
  const leaks = onPages.map(({ pageId, fragments, size }) => {
    const areas = marks.filter(mark => mark.pageId === pageId && mark.keep === 'initials').map(mark => markArea(mark, size.height))
    const units = wordUnits(pageGlyphs(fragments, size)).filter(unit => unit.some(glyph => areas.some(area => glyphCover(area, glyph) !== 'none')))
    return { pageId, size, units }
  })
  const pageIds = new Set(onPages.map(page => page.pageId))
  return widenLeaks(marks, leaks).map(mark => pageIds.has(mark.pageId) && mark.keep === 'initials' ? whole(mark) : mark)
}

function assemble(pages: readonly DocumentPage[], plans: ReadonlyMap<string, PagePlan>, planned: readonly number[], areasOn: (index: number) => RemovalArea[], bytes: Uint8Array, replacements: readonly { index: number; at: Replacement }[], burned: string[], marks: Redaction[], fieldPages: readonly number[]): PreparedRedaction {
  const source: PageSource = { id: `redacted-${createId()}`, bytes: bytes.slice().buffer as ArrayBuffer }
  const rebuilt = pages.map((page, index): DocumentPage => {
    const plan = plans.get(page.id)
    const geometry = plan?.kind === 'raster'
      ? { box: { x: 0, y: 0, ...pageSize(page) }, unit: 1, rotation: 0, cropped: false, previewBox: undefined, hasForms: false, hasXfa: false }
      : { box: page.box, unit: page.unit, rotation: page.rotation }
    const next: DocumentPage = { ...page, ...geometry, sourceId: source.id, sourceIndex: index, ocr: undefined, revisionOf: undefined }
    // A page that is an image only for the sake of another has nothing blacked out.
    if (plan && (page.redaction || areasOn(index).length)) Object.assign(next, { redacted: true, redaction: pageRedaction(page.redaction, plan, areasOn(index), { box: page.box, unit: page.unit, rotation: page.rotation }, { box: next.box, unit: next.unit, rotation: next.rotation }) })
    return next
  })
  const newText: Textbox[] = replacements.map(({ index, at }) => ({ id: createId(), pageId: pages[index].id, x: at.x, y: at.y, text: '', font: at.font, fontSize: at.fontSize, rotation: at.rotation, bold: false, italic: false, underline: false }))
  return { source, replacements: rebuilt, newText, plans: planned.map(index => plans.get(pages[index].id)!), withFields: planned.filter(index => fieldPages.includes(index) && plans.get(pages[index].id)!.kind === 'raster').map(index => pages[index].id), burned, marks }
}
