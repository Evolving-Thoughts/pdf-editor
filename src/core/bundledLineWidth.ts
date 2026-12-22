// How wide the export draws a line of a textbox in a bundled font, from measured advances: the font file itself is loaded only
// for the export, and a textbox's area is asked for on every step (ADR-004).
import type { Textbox } from './model'
import { BUNDLED_LETTERS, BUNDLED_WIDTHS } from './bundledWidths'

interface Metrics { slant: number; advance: ReadonlyMap<string, number> }
const known = new Map<object, Metrics>()
function metricsOf({ font, bold, italic }: Pick<Textbox, 'font' | 'bold' | 'italic'>): Metrics | null {
  const family = BUNDLED_WIDTHS[font]
  if (!family) return null
  // A font without an italic is drawn upright.
  const written = (italic ? family[bold ? 'boldItalic' : 'italic'] : undefined) ?? family[bold ? 'bold' : 'plain']
  if (!written) return null
  let metrics = known.get(written)
  if (!metrics) {
    const widths = written.widths.split(' ').flatMap(run => { const [width, count = 1] = run.split('x').map(Number); return Array<number>(count).fill(width) })
    metrics = { slant: written.slant, advance: new Map([...BUNDLED_LETTERS].flatMap((letter, index) => widths[index] ? [[letter, widths[index]] as const] : [])) }
    known.set(written, metrics)
  }
  return metrics
}

/** Null for a font that is not bundled. A letter the measured file has not comes from another one and counts as estimated. */
export function bundledLineWidth(line: string, box: Pick<Textbox, 'font' | 'bold' | 'italic' | 'fontSize'>, fallback: (c: string) => number): number | null {
  const metrics = metricsOf(box)
  if (!metrics) return null
  let total = 0
  for (const c of line) { const width = metrics.advance.get(c); total += width === undefined ? fallback(c) : width * box.fontSize / 1000 }
  return total + (line.length ? metrics.slant * box.fontSize : 0)
}
