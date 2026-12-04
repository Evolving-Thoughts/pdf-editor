import type { SelectedPart } from '../core/textRedaction'

/** The selected characters per page, read from the PDF.js text layers the selection touches. */
export function selectedTextParts(range: Range, root: ParentNode): { pageIndex: number; parts: SelectedPart[] }[] {
  const result: { pageIndex: number; parts: SelectedPart[] }[] = []
  for (const layer of root.querySelectorAll<HTMLElement>('.page[data-page-index] .textLayer')) {
    if (!range.intersectsNode(layer)) continue
    const parts: SelectedPart[] = []
    for (const span of layer.querySelectorAll<HTMLElement>('[data-fragment]')) {
      const text = span.firstChild
      if (!text || text.nodeType !== Node.TEXT_NODE || !range.intersectsNode(text)) continue
      const length = text.textContent?.length ?? 0
      const from = range.comparePoint(text, 0) >= 0 ? 0 : range.startContainer === text ? range.startOffset : length
      const to = range.comparePoint(text, length) <= 0 ? length : range.endContainer === text ? range.endOffset : 0
      if (to > from) parts.push({ fragment: Number(span.dataset.fragment), from, to })
    }
    if (parts.length) result.push({ pageIndex: Number(layer.closest<HTMLElement>('.page')!.dataset.pageIndex), parts })
  }
  return result
}
