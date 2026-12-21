/** Donor fonts for characters a paragraph's own fonts lack (T21.8). */
import { msg } from '../../i18n'
import { analyze } from './analysis'
import { blockFonts } from './blockPlan'
import type { PageBounds } from './checkedBounds'
import { donorFont } from './editModel'
import type { EditFont } from './editModel'
import { fail } from './refusal'
import { findDonors } from './sameFont'
import type { Donor } from './sameFont'
import type { SourceSelection } from './sourceTypes'

/** Which of `chars` other subsets of the paragraph's typefaces can write, as
 * fonts for the inline editor's live layout. The search runs only when a
 * character is actually missing, never when a document is opened. */
export async function findGlyphSources(input: Uint8Array, selection: SourceSelection, chars: readonly string[], bounds?: PageBounds) {
  if (!selection.runId.startsWith('mixed:') || chars.length > 64 || chars.some((c) => typeof c !== 'string' || Array.from(c).length !== 1)) fail(msg('sourceText.worker.badSearch'))
  const pageIndex = Number(selection.runId.split(':')[1]),
    result = await analyze(input, pageIndex, bounds)
  const index = result.runs.findIndex((r) => r.view.id === selection.runId),
    block = result.blocks.find((b) => b.members.includes(index))
  if (selection.digest !== result.revision || index < 0 || result.runs[index].view.text !== selection.expectedText || !block)
    fail(msg('sourceText.edit.stale'))
  const donors = await findDonors(result.doc, result.revision, blockFonts(block), chars)
  const fonts: EditFont[] = [], order: Donor[] = [], found: [string, number][] = []
  for (const c of chars) {
    const d = donors.get(c)
    if (!d) continue
    if (!order.includes(d)) order.push(d)
    found.push([c, order.indexOf(d)])
  }
  order.forEach((d) => fonts.push(donorFont(d.font, found.filter(([, i]) => order[i] === d).map(([c]) => c))))
  return { fonts, found, absent: chars.filter((c) => !donors.has(c)) }
}
