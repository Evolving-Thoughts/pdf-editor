// The document's own page labels (/PageLabels: i, ii, A-1 …) in a rebuilt file. Not the numbers the app prints on pages
// (../pageLabels). A page keeps the label it had wherever it goes, so it matches what the page and its table of contents say.
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString, type PDFObject } from 'pdf-lib'

const key = PDFName.of
const STYLES = new Set(['D', 'R', 'r', 'A', 'a'])
interface Label { style?: string; prefix?: PDFString | PDFHexString; number: number }
interface Range extends Label { start: number }

/** The ranges of the number tree, by first page. Empty when the document names none. */
function rangesOf(doc: PDFDocument): Range[] {
  const ranges: Range[] = [], seen = new Set<PDFObject>(), pending: (PDFObject | undefined)[] = [doc.catalog.get(key('PageLabels'))]
  while (pending.length) {
    const node = doc.context.lookup(pending.pop())
    if (!(node instanceof PDFDict) || seen.has(node)) continue
    seen.add(node)
    const kids = node.lookup(key('Kids')), entries = node.lookup(key('Nums'))
    if (kids instanceof PDFArray) pending.push(...kids.asArray())
    if (entries instanceof PDFArray) for (let index = 0; index + 1 < entries.size(); index += 2) {
      const start = entries.lookup(index), label = entries.lookup(index + 1)
      if (!(start instanceof PDFNumber) || !(label instanceof PDFDict)) continue
      const style = label.lookup(key('S')), prefix = label.lookup(key('P')), first = label.lookup(key('St'))
      ranges.push({
        start: start.asNumber(),
        style: style instanceof PDFName && STYLES.has(style.decodeText()) ? style.decodeText() : undefined,
        prefix: prefix instanceof PDFString || prefix instanceof PDFHexString ? prefix : undefined,
        number: first instanceof PDFNumber && first.asNumber() >= 1 ? Math.floor(first.asNumber()) : 1,
      })
    }
  }
  return ranges.sort((a, b) => a.start - b.start)
}

/**
 * Writes /PageLabels for the output, one entry of `pages` per page: the document and index it had. A page without a label of
 * its own shows its position, as viewers do. `secure`: prefixes are free text and could name what was blacked out, so they go.
 */
export function carryPageLabels(pages: readonly ({ doc: PDFDocument; index: number } | undefined)[], output: PDFDocument, secure: boolean): void {
  const known = new Map<PDFDocument, Range[]>()
  const labels = pages.map((page, position): Label => {
    const plain = { style: 'D', number: position + 1 }
    if (!page) return plain
    let ranges = known.get(page.doc)
    if (!ranges) known.set(page.doc, ranges = rangesOf(page.doc))
    const range = ranges.findLast(candidate => candidate.start <= page.index)
    if (!range || (secure && !range.style)) return plain
    return { style: range.style, prefix: secure ? undefined : range.prefix, number: range.number + page.index - range.start }
  })
  if (labels.every((label, position) => label.style === 'D' && !label.prefix && label.number === position + 1)) return
  const entries: PDFObject[] = []
  labels.forEach((label, position) => {
    const before = labels[position - 1]
    if (before && before.style === label.style && before.prefix?.toString() === label.prefix?.toString() && (!label.style || label.number === before.number + 1)) return
    const entry = output.context.obj({})
    if (label.style) entry.set(key('S'), key(label.style))
    if (label.prefix) entry.set(key('P'), label.prefix.clone())
    if (label.style && label.number !== 1) entry.set(key('St'), PDFNumber.of(label.number))
    entries.push(PDFNumber.of(position), entry)
  })
  output.catalog.set(key('PageLabels'), output.context.obj({ Nums: entries }))
}
