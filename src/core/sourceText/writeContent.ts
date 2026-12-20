/** Writing an edit into the page: changed content streams, emitted paragraphs and added font resources. */
import { PDFArray, PDFDict, PDFName } from 'pdf-lib'
import type { PDFDocument, PDFRef } from 'pdf-lib'
import type { Analysis } from './analysis'
import type { Run } from './contentState'
import { emitBlock, pdfNumber } from './mixedBlocks'
import type { BlockGlyph, PlacedLine, SourceBlock } from './mixedBlocks'

const n = PDFName.of

/** A font resource an edit adds to the page (a donor font, T21.8). */
export interface FontResource { raw: string; value: PDFRef | PDFDict }
/** Replace changed content streams in place when unshared, copy-on-write otherwise. */
export function writeStreams(
  doc: PDFDocument,
  page: Analysis['page'],
  refs: Analysis['refs'],
  changes: { stream: Run['stream']; text: string }[],
) {
  const newRefs = [...refs]
  let replaced = false
  for (const { stream, text } of changes) {
    let uses = 0
    for (const p of doc.getPages()) {
      const c = p.node.get(n('Contents')),
        v = doc.context.lookup(c),
        values = v instanceof PDFArray ? v.asArray() : c ? [c] : []
      uses += values.filter((r) => r.toString() === stream.ref.toString()).length
    }
    if (uses === 1) doc.context.assign(stream.ref, doc.context.flateStream(text))
    else {
      newRefs[stream.index] = doc.context.register(doc.context.flateStream(text))
      replaced = true
    }
  }
  if (replaced) page.node.set(n('Contents'), doc.context.obj(newRefs))
}
/** Operators that a replaced ' or " show still has to perform. */
export const showPrefix = (r: Run) =>
  r.op === "'"
    ? 'T* '
    : r.op === '"'
      ? `${pdfNumber(r.quote!.aw)} Tw ${pdfNumber(r.quote!.ac)} Tc T* `
      : ''
/** An invisible show with the same text-space advance as `dx`. */
const advanceShow = (r: Run, dx: number) =>
  `[${pdfNumber((-dx * 1000) / (r.state.size * r.state.hz))}] TJ\n`
/** Emission of one laid-out block at its first member; every other member
 * show is replaced by an invisible show of the same advance and the text
 * state of the first member is restored afterwards. */
export function emitAt(result: Analysis, block: SourceBlock, glyphs: readonly BlockGlyph[], placed: readonly PlacedLine[]) {
  const { runs } = result
  const first = runs[block.members[0]],
    ctm = first.state.ctm,
    det = ctm[0] * ctm[3] - ctm[1] * ctm[2]
  const emitted = emitBlock(glyphs, placed, {
    linear: first.state.tm.slice(0, 4),
    toText: (x, y) => {
      const X = x - ctm[4],
        Y = y - ctm[5]
      return [(ctm[3] * X - ctm[2] * Y) / det, (-ctm[1] * X + ctm[0] * Y) / det]
    },
    toPage: (e, f) => [ctm[0] * e + ctm[2] * f + ctm[4], ctm[1] * e + ctm[3] * f + ctm[5]],
  })
  const restore =
    `${first.fontRaw} ${pdfNumber(first.state.size)} Tf\n${first.fill}\n` +
    `${pdfNumber(first.state.tc)} Tc\n${pdfNumber(first.state.tw)} Tw\n` +
    `${first.state.lm.map(pdfNumber).join(' ')} Tm\n` +
    advanceShow(first, first.state.dx + first.advance)
  const edits = block.members.map((index, i) => {
    const r = runs[index]
    // Operands may directly follow an operator (e.g. `0.2 Tc[...]TJ`): always delimit.
    return { stream: r.stream, start: r.token.start, end: r.end, text: i ? ` ${showPrefix(r)}${advanceShow(r, r.advance)}` : `\n${emitted.content}${restore}` }
  })
  return { expected: emitted.expected, edits }
}
/** Copy-on-write: only this page gets the additional fonts, shared or inherited resources stay. */
export function addFontResources(result: Analysis, resources: readonly FontResource[]) {
  if (!resources.length) return
  const { doc, page } = result,
    current = page.node.Resources(),
    fonts = current?.lookupMaybe(n('Font'), PDFDict)
  const nextFonts = fonts ? fonts.clone(doc.context) : doc.context.obj({})
  for (const r of resources) nextFonts.set(n(r.raw.slice(1)), r.value)
  const next = current ? current.clone(doc.context) : doc.context.obj({})
  next.set(n('Font'), nextFonts)
  page.node.set(n('Resources'), next)
}
