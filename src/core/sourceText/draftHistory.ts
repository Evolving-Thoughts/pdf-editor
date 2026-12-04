/** Local undo/redo for unchecked inline paragraph drafts. Drafts live only in
 * the correction panel until a checked candidate is applied; this history lets
 * the toolbar and Ctrl+Z step through them before anything touches the PDF. */
export interface DraftRange { start: number; end: number; backward?: boolean }
export interface DraftState {
  /** Changed paragraphs only: block id → edited text. */
  drafts: Readonly<Record<string, string>>
  /** Paragraph with the caret, if any. */
  active: { id: string; range: DraftRange } | null
}
type Kind = 'insert' | 'delete' | 'other'
export interface DraftHistory {
  past: DraftState[]
  future: DraftState[]
  /** Last recorded edit; consecutive typing in one word is one step. */
  group?: { id: string; kind: Kind; at: number }
}
/** Who takes an undo or redo: unchecked drafts first, the document only when
 * stepping it could not throw away anything unchecked. */
export function historyStep(draftCan: boolean, unchecked: boolean, documentCan: boolean): 'draft' | 'document' | null {
  if (draftCan) return 'draft'
  return documentCan && !unchecked ? 'document' : null
}

export const emptyHistory = (): DraftHistory => ({ past: [], future: [] })
export const COALESCE_MS = 1000
const HISTORY_LIMIT = 200

function kindOf(before: string, after: string): { kind: Kind; char?: string } {
  if (after.length === before.length + 1) {
    let i = 0
    while (i < before.length && before[i] === after[i]) i++
    if (before.slice(i) === after.slice(i + 1)) return { kind: 'insert', char: after[i] }
  }
  if (after.length === before.length - 1) {
    let i = 0
    while (i < after.length && before[i] === after[i]) i++
    if (before.slice(i + 1) === after.slice(i)) return { kind: 'delete' }
  }
  return { kind: 'other' }
}

/** Set a paragraph's text; an unchanged paragraph is no draft. */
export function withDraft(state: DraftState, id: string, text: string, original: string, range: DraftRange): DraftState {
  const drafts = { ...state.drafts }
  if (text === original) delete drafts[id]
  else drafts[id] = text
  return { drafts, active: { id, range } }
}

/** Record `before` as an undo step for an edit of paragraph `id`, unless the
 * edit continues the current typing group (same paragraph and kind, within
 * COALESCE_MS; a typed blank starts a new group). */
export function recordEdit(history: DraftHistory, before: DraftState, id: string, previous: string, next: string, now: number): DraftHistory {
  if (previous === next) return history
  const { kind, char } = kindOf(previous, next), g = history.group
  const continues = !!g && g.id === id && g.kind === kind && kind !== 'other' && now - g.at < COALESCE_MS && !(kind === 'insert' && char !== undefined && /\s/.test(char))
  const group = { id, kind, at: now }
  if (continues) return { ...history, future: [], group }
  return { past: [...history.past, before].slice(-HISTORY_LIMIT), future: [], group }
}
/** Record a non-typing change (e.g. discarding a paragraph) as its own step. */
export const recordStep = (history: DraftHistory, before: DraftState): DraftHistory =>
  ({ past: [...history.past, before].slice(-HISTORY_LIMIT), future: [], group: undefined })

export function undoDraft(history: DraftHistory, current: DraftState): { history: DraftHistory; state: DraftState } | null {
  const state = history.past.at(-1)
  if (!state) return null
  return { state, history: { past: history.past.slice(0, -1), future: [current, ...history.future], group: undefined } }
}
export function redoDraft(history: DraftHistory, current: DraftState): { history: DraftHistory; state: DraftState } | null {
  const state = history.future[0]
  if (!state) return null
  return { state, history: { past: [...history.past, current], future: history.future.slice(1), group: undefined } }
}

/** Rename or drop (null) draft keys: a paragraph taken into the PDF leaves the
 * history, so undo never brings its old text back as a draft; a paragraph that
 * moved down keeps its drafts under its new key. */
export function mapDraftState(state: DraftState, key: (id: string) => string | null): DraftState {
  const drafts: Record<string, string> = {}
  for (const [id, text] of Object.entries(state.drafts)) { const to = key(id); if (to !== null) drafts[to] = text }
  const active = state.active && key(state.active.id)
  return { drafts, active: state.active && active ? { ...state.active, id: active } : null }
}
export const mapDraftKeys = (history: DraftHistory, key: (id: string) => string | null): DraftHistory => ({
  past: history.past.map(s => mapDraftState(s, key)), future: history.future.map(s => mapDraftState(s, key)), group: undefined,
})
const sameDrafts = (a: DraftState, b: DraftState) => {
  const ka = Object.keys(a.drafts), kb = Object.keys(b.drafts)
  return ka.length === kb.length && ka.every(k => a.drafts[k] === b.drafts[k])
}
/** Drop steps whose drafts equal their neighbour towards `current`: undo and redo always change something. */
export function compactHistory(history: DraftHistory, current: DraftState): DraftHistory {
  const past: DraftState[] = []
  history.past.forEach((s, i) => { if (!sameDrafts(s, history.past[i + 1] ?? current)) past.push(s) })
  const future: DraftState[] = []
  history.future.forEach((s, i) => { if (!sameDrafts(s, i ? history.future[i - 1] : current)) future.push(s) })
  return { past, future, group: undefined }
}
