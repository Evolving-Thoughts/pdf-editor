/** T21.8 search state of the inline editor: per paragraph and missing
 * character of one page source, explicit instead of loose flags.
 *
 *   (no entry) ──search──▶ searching{run} ──answer──▶ found{font} | absent
 *                                         └─failed──▶ absent
 *
 * The scope is the page source buffer: another page source (other page, a
 * change taken into the PDF, another document) starts empty. Answers carry
 * scope and run; one for another scope or an older run is dropped. */
import type { EditFont } from './editModel'

export type CharSearch =
  | { kind: 'searching'; run: number }
  | { kind: 'found'; font: EditFont }
  | { kind: 'absent' }
export interface GlyphSearch {
  scope: unknown
  run: number
  /** Key: paragraph id + character. */
  items: Readonly<Record<string, CharSearch>>
}
export type GlyphEvent =
  | { type: 'scope'; scope: unknown }
  | { type: 'search'; scope: unknown; block: string; chars: readonly string[] }
  | { type: 'answer'; scope: unknown; run: number; block: string; fonts: ReadonlyMap<string, EditFont | null> }
  | { type: 'failed'; scope: unknown; run: number; block: string; chars: readonly string[] }

export const NO_SEARCH: GlyphSearch = { scope: null, run: 0, items: {} }
const keyOf = (block: string, char: string) => `${block}\u0001${char}`

export function glyphStep(state: GlyphSearch, event: GlyphEvent): GlyphSearch {
  if (event.type === 'scope') return event.scope === state.scope ? state : { scope: event.scope, run: state.run, items: {} }
  if (event.scope !== state.scope) return state
  if (event.type === 'search') {
    const run = state.run + 1, items = { ...state.items }
    for (const c of event.chars) if (!items[keyOf(event.block, c)]) items[keyOf(event.block, c)] = { kind: 'searching', run }
    return { ...state, run, items }
  }
  const items = { ...state.items }
  const chars = event.type === 'answer' ? [...event.fonts.keys()] : event.chars
  for (const c of chars) {
    const k = keyOf(event.block, c), item = items[k]
    if (item?.kind !== 'searching' || item.run !== event.run) continue
    const font = event.type === 'answer' ? event.fonts.get(c) : null
    items[k] = font ? { kind: 'found', font } : { kind: 'absent' }
  }
  return { ...state, items }
}

/** Characters of a paragraph not searched yet. */
export const unsearched = (state: GlyphSearch, block: string, chars: readonly string[]) => chars.filter(c => !state.items[keyOf(block, c)])

/** Fonts lending characters to a paragraph (for its live layout). */
export function donorsFor(state: GlyphSearch, block: string): EditFont[] {
  const out: EditFont[] = []
  for (const [k, item] of Object.entries(state.items))
    if (item.kind === 'found' && k.startsWith(`${block}\u0001`) && !out.includes(item.font)) out.push(item.font)
  return out
}

/** Where the search for these still-missing characters stands. */
export function searchPhase(state: GlyphSearch, block: string, chars: readonly string[]): 'unsearched' | 'searching' | 'absent' {
  const items = chars.map(c => state.items[keyOf(block, c)])
  if (items.some(i => !i)) return 'unsearched'
  return items.some(i => i?.kind === 'searching') ? 'searching' : 'absent'
}
