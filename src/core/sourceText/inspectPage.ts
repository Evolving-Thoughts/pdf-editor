/** What „Text ändern“ offers on a page: the editable runs, the paragraph models for the inline editor and the page's rectangles. */
import { msg } from '../../i18n'
import type { PageRect } from '../rects'
import { analyze } from './analysis'
import type { Analysis } from './analysis'
import { blockSpace } from './blockPlan'
import type { PageBounds } from './checkedBounds'
import { editModels } from './editModel'
import { editable, offeredBlocks } from './eligibility'
import type { SourceBlock } from './mixedBlocks'
import { fail } from './refusal'
import type { Rect } from './sourceGeometry'
import type { SourceRun } from './sourceTypes'

export async function inspectPageSource(bytes: Uint8Array, pageIndex: number, bounds?: PageBounds) {
  const result: Analysis = await analyze(bytes, pageIndex, bounds)
  // A block is offered only as a whole; one unsafe member keeps it fragment-only.
  const { views, offered } = offeredBlocks(result),
    member = new Map<number, SourceBlock>()
  for (const block of offered) for (const i of block.members) member.set(i, block)
  // One shared object per block: structured clone sends shared objects once,
  // not once per member run (HTML renderers emit one run per character).
  const paragraphs = new Map<SourceBlock, NonNullable<SourceRun['paragraph']>>()
  const paragraphOf = (block: SourceBlock) => {
    let p = paragraphs.get(block)
    if (!p)
      paragraphs.set(block, (p = {
        text: block.text,
        lineCount: block.lines.length,
      }))
    return p
  }
  const runs: SourceRun[] = []
  result.runs.forEach((r, i) => {
    const block = member.get(i)
    if (!block && !editable(r)) return
    const characters = views[i]
    runs.push({
      ...r.view,
      selection: characters ? { characters, groupId: block?.id } : undefined,
      paragraph: block ? paragraphOf(block) : undefined,
    })
  })
  if (!runs.length)
    fail(msg('sourceText.pdf.noText', pageIndex + 1))
  // Page content once for all blocks; each block lists its own rectangles.
  const rectOf = new Map<number, number>(),
    rects: PageRect[] = []
  const plain = (r: Rect): PageRect => ({ left: r.left, right: r.right, bottom: r.bottom, top: r.top })
  result.runs.forEach((r, i) => {
    if (!r.view.text.trim()) return
    rectOf.set(i, rects.length)
    rects.push(plain(r.bounds))
  })
  for (const o of result.obstacles) rects.push(plain(o))
  const models = editModels(
    offered.map((block) => ({
      block,
      runId: result.runs[block.members[0]].view.id,
      expectedText: result.runs[block.members[0]].view.text,
      ...blockSpace(result, block, rectOf),
    })),
  )
  return { digest: result.revision, runs, ...models, rects }
}
