// Outcome of the automatic save of the open draft (framework-free, ADR-004).
// Only the outcome is kept; the time of the last success comes from the stored draft.

export type AutoSave =
  /** Nothing saved since opening that the person changed: the line says saving is on, not that it happened. */
  | { kind: 'idle' }
  /** The last write worked; `recovered` once right after a failure. */
  | { kind: 'saved'; draftId: string; recovered: boolean }
  /** The last automatic write failed; the next change tries again. `full`: for want of room, so deleting older entries helps. */
  | { kind: 'failed'; draftId: string; full?: true }

/** `changed`: the saved state differs from the one opened. The write right after opening is not news for the person. */
export type AutoSaveEvent = { type: 'saved'; draftId: string; changed: boolean } | { type: 'failed'; draftId: string; full?: boolean } | { type: 'reset' }

export const NO_AUTO_SAVE: AutoSave = { kind: 'idle' }

/** Unchanged outcomes return the same state, so a repeated failure is not announced again. */
export function autoSaveStep(state: AutoSave, event: AutoSaveEvent): AutoSave {
  if (event.type === 'reset') return NO_AUTO_SAVE
  const same = state.kind !== 'idle' && state.draftId === event.draftId
  if (event.type === 'failed') {
    if (same && state.kind === 'failed' && !!state.full === !!event.full) return state
    return { kind: 'failed', draftId: event.draftId, ...(event.full ? { full: true } : {}) }
  }
  if (!same && !event.changed) return NO_AUTO_SAVE
  if (same && state.kind === 'saved' && !state.recovered) return state
  return { kind: 'saved', draftId: event.draftId, recovered: same && state.kind === 'failed' }
}

/** The outcome as far as it concerns the open draft. */
export function autoSaveFor(state: AutoSave, draftId: string | null): AutoSave {
  return state.kind !== 'idle' && state.draftId === draftId ? state : NO_AUTO_SAVE
}
