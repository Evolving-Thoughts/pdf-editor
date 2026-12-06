/** „Etwas enger setzen“: the character spacing (Tc) of a whole paragraph is
 * reduced so its lines get a few percent narrower. Never more than
 * TIGHTEN_MAX percent, never the glyph size; only after the person chose it. */
import { glyphAdvance } from './mixedBlocks'
import type { SourceBlock } from './mixedBlocks'
import { inlineLayout } from './inlineLayout'
import type { BlockLimits } from './inlineLayout'

export const TIGHTEN_MAX = 5

export function tightenBlock(block: SourceBlock, percent: number): SourceBlock {
  const p = Math.min(TIGHTEN_MAX, Math.max(0, Math.round(percent)))
  if (!p) return block
  const visible = block.glyphs.filter(g => g.char.trim())
  const mean = visible.reduce((sum, g) => sum + g.width, 0) / Math.max(1, visible.length)
  const less = (p / 100) * mean
  const glyphs = block.glyphs.map(g => {
    const t = { ...g, tc: g.tc - less / g.scale }
    t.width = glyphAdvance(t)
    return t
  })
  return { ...block, glyphs, tightened: p }
}

/** The smallest whole percentage (1 … TIGHTEN_MAX) at which `text` fits, or null. */
export function tighteningFor(block: SourceBlock, text: string, limits: BlockLimits): number | null {
  for (let p = 1; p <= TIGHTEN_MAX; p++)
    if (inlineLayout(tightenBlock(block, p), text, limits)?.status.kind === 'ok') return p
  return null
}
