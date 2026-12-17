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
import type { FontCleanFailure } from '../redaction/fontClean'
import type { PagePlan, RemovalArea } from '../redaction/remove'
import type { RedactionStep } from '../redactionRun'
import { snapshotDocument, type DocumentSnapshot } from './documentOutput'
import { reframeArea } from '../sourceText/pageBounds'
import type { RasterizedPage } from './loadPdf'
import type { Replacement } from './pageText'
import type { ComposedRedaction, FinishInput, FinishOutput, RasterRow } from './redactionPipeline'
import { MessageError, msg, type Msg } from '../../i18n'

/** pdf.js on a composed file: text geometry, page images, replacement starts. Page indices from 0. */
export interface RedactionView {
  text(pageIndex: number): Promise<SearchFragment[]>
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
  /** Additions drawn into the pages because they reach into an area; all others stay additions. */
  burned: string[]
  /** The areas as applied: the pending ones, or more where words were made whole (Review A, Codex 4). Which fields and
   *  comments go, and what the confirmation says, follows these (Review Codex r2 2). */
  marks: Redaction[]
}

export const VERIFICATION_FAILED = msg('export.verificationFailed')

/** R34: fonts that cannot be cleaned, named with their pages; nothing is applied. */
export function fontFailureMessage(failures: readonly FontCleanFailure[]): Msg {
  const pages = (indices: readonly number[]) => indices.map(index => index + 1)
  const content = failures.filter(f => f.font === 'Inhalt'), fonts = failures.filter(f => f.font !== 'Inhalt')
  return msg('export.fontsFailed', fonts.map(f => ({ name: f.font.replace(/^[A-Z]{6}\+/, ''), pages: pages(f.pageIndices) })), content.map(f => pages(f.pageIndices)))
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

/** `widened`: the run again after words that showed more than their initials were made whole (Review A); once only. */
export async function prepareRedaction(original: Uint8Array, state: EditorState, env: RedactionEnv, onStep?: (step: RedactionStep) => void, widened = false): Promise<PreparedRedaction> {
  const snapshot = snapshotDocument(original, state), pages = snapshot.state.pages ?? [], marks = snapshot.state.redactions ?? []
  onStep?.('reading')
  const composed = await env.compose(snapshot)
  const areasOn = (index: number) => composed.areas.filter(a => a.pageIndex === index)
  const marksOn = (index: number) => marks.filter(m => m.pageId === pages[index].id)
  const affected = [...new Set(composed.areas.map(a => a.pageIndex))].sort((a, b) => a - b)
  const plans = new Map(composed.plans.map(plan => [plan.pageId, plan]))
  const planOf = (index: number) => plans.get(pages[index].id)!
  const view = await env.open(composed.composite)
  try {
    // Read before anything is removed; text that stays visible elsewhere is no canary.
    const read = await Promise.all(pages.map(async (_, index) => ({ fragments: await view.text(index), size: await view.size(index) })))
    const canaries = canaryTexts(read.map(({ fragments, size }, index) => ({ fragments, height: size.height, areas: areasOn(index) })))
    const initialsOn = (index: number) => marksOn(index).filter(mark => mark.keep === 'initials')
    const wordsBefore = new Map(affected.filter(index => initialsOn(index).length).map(index => [index, pageGlyphs(read[index].fragments, read[index].size)]))
    for (let round = 0; ; round++) {
      const rasterPages = affected.filter(index => planOf(index).kind === 'raster'), rasters: RasterRow[] = [], replacements: { index: number; at: Replacement }[] = []
      // A page image cannot be read again, so the estimated boundary after an initial is not checked there (Review Codex 4):
      // such words are redacted whole before painting. Each run has fewer initials areas, so this ends.
      const guessed = rasterPages.filter(index => initialsOn(index).length)
      if (guessed.length) return prepareRedaction(original, { ...state, redactions: wholeWords(marks, guessed.map(index => ({ index, pageId: pages[index].id, ...read[index] }))) }, env, onStep, widened)
      if (rasterPages.length) onStep?.('images')
      for (const index of rasterPages) {
        const image = await view.rasterize(index, marksOn(index))
        rasters.push({ pageIndex: index, png: image.png })
        replacements.push(...image.replacements.map(at => ({ index, at })))
      }
      onStep?.('checking')
      const finished = await env.finish({ removed: composed.removed, pages, rasters, areas: composed.areas, canaries, vanish: composed.vanish })
      if (finished.kind === 'fonts') throw new MessageError(fontFailureMessage(finished.failures))
      const failing = new Set<number>()
      let anywhere = false
      for (const finding of finished.findings) { if ('pageIndex' in finding) failing.add(finding.pageIndex); else anywhere = true }
      // pdf.js reads the finished pages anew: no text element with a box in an area.
      const result = await env.open(finished.bytes)
      const leaks: { pageId: string; size: { width: number; height: number }; units: GlyphBox[][] }[] = []
      try {
        for (const index of affected) {
          const fragments = await result.text(index), size = await result.size(index)
          if (textInAreas({ fragments, height: size.height, areas: areasOn(index) }).length) failing.add(index)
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
        return assemble(pages, plans, affected, areasOn, finished.bytes, replacements, composed.burned, marks)
      }
      // A failing page falls back to its image once; anything else fails the whole run.
      const precise = affected.filter(index => planOf(index).kind === 'precise')
      const switching = anywhere ? precise : precise.filter(index => failing.has(index))
      const stuck = [...failing].some(index => !precise.includes(index))
      if (round > 0 || stuck || !switching.length) throw new MessageError(VERIFICATION_FAILED)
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

function assemble(pages: readonly DocumentPage[], plans: ReadonlyMap<string, PagePlan>, affected: readonly number[], areasOn: (index: number) => RemovalArea[], bytes: Uint8Array, replacements: readonly { index: number; at: Replacement }[], burned: string[], marks: Redaction[]): PreparedRedaction {
  const source: PageSource = { id: `redacted-${createId()}`, bytes: bytes.slice().buffer as ArrayBuffer }
  const rebuilt = pages.map((page, index): DocumentPage => {
    const plan = plans.get(page.id)
    const geometry = plan?.kind === 'raster'
      ? { box: { x: 0, y: 0, ...pageSize(page) }, unit: 1, rotation: 0, cropped: false, previewBox: undefined, hasForms: false, hasXfa: false }
      : { box: page.box, unit: page.unit, rotation: page.rotation }
    const next: DocumentPage = { ...page, ...geometry, sourceId: source.id, sourceIndex: index, ocr: undefined, revisionOf: undefined }
    if (plan) Object.assign(next, { redacted: true, redaction: pageRedaction(page.redaction, plan, areasOn(index), { box: page.box, unit: page.unit, rotation: page.rotation }, { box: next.box, unit: next.unit, rotation: next.rotation }) })
    return next
  })
  const newText: Textbox[] = replacements.map(({ index, at }) => ({ id: createId(), pageId: pages[index].id, x: at.x, y: at.y, text: '', font: at.font, fontSize: at.fontSize, rotation: at.rotation, bold: false, italic: false, underline: false }))
  return { source, replacements: rebuilt, newText, plans: affected.map(index => plans.get(pages[index].id)!), burned, marks }
}
