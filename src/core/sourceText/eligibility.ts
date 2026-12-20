/** Eligibility: which runs may join a paragraph, which fragments may be changed on their own,
 * and which paragraphs are offered with proved selection geometry. */
import type { Run } from './contentState'
import { supportedSourceText } from './encoding'
import { codeAdvance } from './mixedBlocks'
import type { Analysis } from './analysis'

/** Characters of a run per code (an ActualText glyph carries its whole text). */
const runChars = (run: Run) =>
  run.actual !== undefined ? [run.actual] : run.codes.map((c) => run.font.decode.get(c) ?? '')
/** A fragment may join a reconstructed block only as unrotated, unmirrored,
 * evenly scaled horizontal text without Tz/rise, with proved widths and
 * characters from the supported alphabet. */
export function blockEligible(run: Run) {
  const chars = runChars(run)
  return (
    !run.locked &&
    !!run.fontRaw &&
    run.codes.length > 0 &&
    run.scale !== undefined &&
    run.state.hz === 1 &&
    run.state.rise === 0 &&
    Math.abs(run.state.tc) <= run.state.size &&
    Math.abs(run.state.tw) <= run.state.size &&
    supportedSourceText(chars.join('')) &&
    run.codes.every((code, i) => {
      const char = chars[i]
      return (
        !!char &&
        Array.from(char).length <= 4 &&
        (Number.isFinite(run.font.advances?.get(code)) ||
          (Array.from(char).length === 1 && run.font.codec.encode(char).ok))
      )
    })
  )
}
/** Single-fragment correction (no block): 1:1 characters the font encodes. */
export function editable(run: Run) {
  return (
    !run.locked &&
    run.actual === undefined &&
    run.scale !== undefined &&
    run.state.hz === 1 &&
    run.state.rise === 0 &&
    supportedSourceText(run.view.text) &&
    run.codes.every(
      (code) => Array.from(run.font.decode.get(code) ?? '').length === 1,
    ) &&
    !!run.view.text.trim() &&
    run.font.codec.encode(run.view.text).ok
  )
}
/** Per-character selection geometry of a run, or undefined when it cannot be proved. */
function runGeometry(r: Run) {
  const scale = r.scale ?? 1,
    chars = runChars(r)
  // Locked spans (e.g. multi-code ActualText) have no per-code characters.
  if (chars.length !== r.codes.length) return undefined
  let offset = 0
  const characters = r.codes.flatMap((code, i) => {
    // Preserve original TJ positioning and Tc/Tw, not replacement metrics.
    offset -= ((r.adjustments[i] ?? 0) * r.state.size * scale) / 1000
    const char = chars[i]
    const width =
      ((codeAdvance(r.font, code, char) * r.state.size) / 1000 +
        r.state.tc +
        (r.font.codeBytes === 1 && code === 32 ? r.state.tw : 0)) *
      scale
    // A ligature glyph is split evenly for selection geometry only.
    const parts = Array.from(char).length
    const value = Array.from({ length: parts }, (_, k) => ({
      offset: offset + (width * k) / parts,
      width: width / parts,
    }))
    offset += width
    return value
  })
  return characters.length === r.view.text.length &&
    characters.every(
      (c, i) =>
        Number.isFinite(c.offset) &&
        Number.isFinite(c.width) &&
        c.width > 0 &&
        (i === 0 || c.offset >= characters[i - 1].offset),
    )
    ? characters
    : undefined
}
/** Blocks offered for inline editing: every member has proved geometry. */
export function offeredBlocks(result: Analysis) {
  const views = result.runs.map(runGeometry)
  return { views, offered: result.blocks.filter((block) => block.members.every((i) => views[i])) }
}
