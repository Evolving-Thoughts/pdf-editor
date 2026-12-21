/** Analysis of one page for „Text ändern“: the document read, the page's runs and obstacles, the paragraphs
 * (blocks) rebuilt from the runs, and the edges new text must stay inside. Every edit is checked by analysing
 * the written PDF again. */
import { checkedBounds } from './checkedBounds'
import type { PageBounds } from './checkedBounds'
import { blockEligible } from './eligibility'
import { buildBlocks } from './mixedBlocks'
import type { BlockInput } from './mixedBlocks'
import { readContent } from './readContent'
import { readDocument } from './readDocument'
import { pageRect } from './sourceGeometry'
import type { Rect } from './sourceGeometry'
import { structureLocks } from './structureLocks'

export async function analyze(input: Uint8Array, pageIndex: number, given?: PageBounds) {
  const bounds = checkedBounds(given)
  const { doc, page, revision } = await readDocument(input, pageIndex)
  const structure = structureLocks(doc, page),
    { mcidOwner } = structure
  const { runs, obstacles, annotationCount, barriers, refs } = await readContent(doc, page, pageIndex, bounds, structure)
  const inputs: BlockInput[] = runs.map((run, index) => {
    const scale = run.scale ?? 1
    return {
      index,
      codes: run.codes,
      chars: run.actual !== undefined ? [run.actual] : run.codes.map((c) => run.font.decode.get(c) ?? '\ufffd'),
      actual: run.actual !== undefined,
      adjustments: run.adjustments,
      font: run.font,
      fontRaw: run.fontRaw,
      fill: run.fill,
      tf: run.state.size,
      tc: run.state.tc,
      tw: run.state.tw,
      scale,
      size: run.state.size * scale,
      x: run.view.x,
      baseline: run.view.baseline,
      advance: run.advance * scale,
      eligible: blockEligible(run),
      key: [
        run.mcid !== undefined && mcidOwner.has(run.mcid) ? `e${mcidOwner.get(run.mcid)}` : run.mc,
        run.paint,
        JSON.stringify(run.clip ?? null),
        run.state.ctm.join(','),
        run.state.tm.slice(0, 4).join(','),
        run.state.gs,
      ].join('|'),
      tagged: run.tagged,
    }
  })
  const blocks = buildBlocks(inputs, pageIndex, [...obstacles.slice(0, annotationCount), ...barriers])
  // Edges new text must stay inside: the page's own boxes and the part the app shows.
  const limits: Rect[] = [...[page.getMediaBox(), page.getCropBox()].map(pageRect), ...(bounds.frame ? [bounds.frame] : [])]
  return { doc, page, runs, obstacles, revision, refs, blocks, inputs, limits, bounds }
}
export type Analysis = Awaited<ReturnType<typeof analyze>>
