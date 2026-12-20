// What is selected on the page (T26.16) as the editor holds it: the choice, „Auswählen“ on touch, and what follows from both
// for the views, the bars and the screen reader. The rules live in the core (`core/selection.ts`).
import { useCallback, useMemo, useState, type SetStateAction } from 'react'
import type { EditorStore } from '../core/editorStore'
import { focusGoalOf, type ActionVia } from '../core/focusGoal'
import type { ActionResult } from '../core/objectActions'
import type { Redaction } from '../core/redactions'
import {
  chosenShapes, holdsPage, isSelected, liveSelection, NO_SELECTION, NOT_PICKING, pickingAfter, selectedIds, selectIds, selectionAfter,
  selectionUnits, selectOne, showsGroup, soleId, type Picking, type Selection,
} from '../core/selection'
import { focusOn } from './focusGoal'
import type { Tool } from './tools'
import { groupName, selectionLayer } from './usePageSelection'

const NO_MARKS: Redaction[] = []

/** The choice itself. It comes before the workspace, whose editor mode selects through `selectSingle`. */
export function useSelectionState() {
  const [picking, setPicking] = useState<Picking>(NOT_PICKING)
  const [chosen, setSelection] = useState<Selection>(NO_SELECTION)
  /** The views select one thing at a time; a group stays when a view only clears (by update) a selection it does not hold. */
  const selectSingle = useCallback((next: SetStateAction<string | null>) => {
    // Choosing one thing outright (a click, a tool, a jump) ends „Auswählen“ too.
    if (typeof next !== 'function') setPicking(NOT_PICKING)
    setSelection(current => {
      const sole = soleId(current), value = typeof next === 'function' ? next(sole) : next
      return value === sole && (typeof next === 'function' || current.kind !== 'many') ? current : selectOne(value)
    })
  }, [])
  return { picking, setPicking, chosen, setSelection, selectSingle }
}

export type SelectionState = ReturnType<typeof useSelectionState>

/** The selection as it stands in the document now, and the one place that takes over what is chosen after an action (T32.3). */
export function useSelection(state: SelectionState, store: EditorStore, now: { tool: Tool; lifted: boolean; pageBusy: boolean }) {
  const { picking, setPicking, chosen, setSelection, selectSingle } = state
  const redactions = store.state.redactions ?? NO_MARKS
  const overlays = store.state.overlays
  // Ids that are gone (deleted, undone) leave it here.
  const selection = useMemo(() => liveSelection(chosen, overlays, redactions), [chosen, overlays, redactions])
  /** The pending redaction areas chosen: a fill or „Bereich entfernen“ reaches all of them. */
  const chosenMarks = useMemo(() => redactions.filter(mark => isSelected(selection, mark.id)), [redactions, selection])
  const shapes = useMemo(() => chosenShapes(selection, overlays), [overlays, selection])
  /** „3 Ergänzungen gewählt“ for a group; a drawing of several strokes counts once (T27.7). */
  const announced = showsGroup(selection, overlays)
    ? groupName(selectionLayer(store, selection) === 'redaction' ? selectedIds(selection).length : selectionUnits(overlays, selectedIds(selection)).length, selectionLayer(store, selection))
    : ''
  /** „Auswählen“ holds only with the select tool on an editable page. */
  const pickingPage = picking.kind === 'on' && now.tool === 'select' && !now.lifted && !now.pageBusy ? picking.pageId : null
  /** What is chosen after an action (T32.3), taken over here and nowhere else. „Auswählen“ belongs to one page: it ends when the choice moves on. */
  const settle = useCallback(({ after }: ActionResult, via?: ActionVia) => {
    if (after.kind === 'same') return
    const pages = store.state.pages
    setPicking(current => pickingAfter(current, after, pages))
    setSelection(current => selectionAfter(current, after))
    focusOn(focusGoalOf({ kind: 'action', after, via }, store.state.overlays))
  }, [setPicking, setSelection, store])
  /** A drawing is chosen as a whole, like a press on one of its lines (T27.7). */
  const choose = useCallback((ids: readonly string[]) => { setPicking(NOT_PICKING); setSelection(selectIds(ids)) }, [setPicking, setSelection])
  const holds = useCallback((pageId: string) => holdsPage(selection, overlays, redactions, pageId), [overlays, redactions, selection])
  return {
    selection, selectedId: soleId(selection), chosenMarks, chosenShapes: shapes, announced, pickingPage, holds,
    settle, choose, setSelection, setPicking, selectSingle,
  }
}

export type EditorSelection = ReturnType<typeof useSelection>
