// Schwärzen and Markieren from text (T29.2): a selection or search hits become pending areas or Textmarker, the cut areas are
// covered, and „Schwärzung anwenden“ runs, each as one named step of the pending redactions.
import { useCallback, useEffect } from 'react'
import { focusGoalOf } from '../core/focusGoal'
import type { ActionResult } from '../core/objectActions'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { Made, PlaceTool } from '../core/placing'
import { plainProblem } from '../core/plainProblem'
import type { Redaction } from '../core/redactions'
import { selectIds, type Selection } from '../core/selection'
import type { ShapeStyle } from '../core/shapes'
import type { textOf } from '../core/textCache'
import { bandMarkers, selectionBands } from '../core/textHighlight'
import { selectionPolygons, type RedactionTarget } from '../core/textRedaction'
import type { WordKeep } from '../core/initials'
import type { Workspace } from '../core/workspace'
import { t } from '../i18n'
import { focusOn } from './focusGoal'
import type { HeldSelection } from './objectFocus'
import { selectedTextParts } from './textSelection'

export interface TextRedactionScreen {
  workspace: Workspace<HeldSelection>
  pdf: PdfHandle | null
  loadText: ReturnType<typeof textOf>['text']
  redactionFill: Redaction['fill']
  wordKeep: WordKeep
  markerStyle: ShapeStyle
  redactionBusy: boolean
  pageBusy: boolean
  /** The redaction just applied was taken back from the export (Reparatur). */
  repaired: boolean
  place(tool: PlaceTool, what: { made: Made }): ActionResult
  setSelection(selection: Selection): void
  setNotice(text: string | null): void
  setError(text: string | null): void
}

export function useTextRedaction(inputs: TextRedactionScreen) {
  const { workspace, pdf, loadText, redactionFill, wordKeep, markerStyle, redactionBusy, pageBusy, repaired, place, setSelection, setNotice, setError } = inputs
  const { store, session, mode, pending } = workspace
  const markText = useCallback((targets: RedactionTarget[]) => pending.markText(targets, redactionFill), [pending, redactionFill])
  const addTextRedactions = useCallback((targets: RedactionTarget[]) => markText(targets).length, [markText])
  /** The selected text, page by page; undefined without a selection. Resolves to nothing when the pages changed meanwhile. */
  const selectedTargets = useCallback((): Promise<RedactionTarget[] | null> | undefined => {
    const selection = window.getSelection(), pages = store.state.pages
    if (!pdf || !pages || !selection?.rangeCount || selection.isCollapsed) return
    const chosen = selectedTextParts(selection.getRangeAt(0), document)
    return Promise.all(chosen.map(async ({ pageIndex, parts }) => {
      const text = await loadText(pageIndex)
      return { pageId: pages[pageIndex].id, size: text.size, polygons: selectionPolygons(text.fragments, parts), glyphs: text.glyphs }
    })).then(targets => store.state.pages === pages ? targets : null)
  }, [pdf, store, loadText])
  /** What was made from a selection is chosen together, as far as it lies on its first page; the focus moves on to the first. */
  const chooseMade = useCallback((made: readonly { id: string; pageId: string }[]) => {
    if (!made[0]) return
    setSelection(selectIds(made.filter(item => item.pageId === made[0].pageId).map(item => item.id)))
    focusOn(focusGoalOf({ kind: 'made', ids: made.map(item => item.id) }, []))
  }, [setSelection])
  const redactSelection = useCallback(() => {
    void selectedTargets()?.then(targets => {
      if (!targets) return
      const marks = markText(targets.map(target => wordKeep === 'initials' ? { ...target, keep: wordKeep } : target)), added = marks.length
      window.getSelection()?.removeAllRanges()
      // The button goes with the selection: the areas are chosen, so a fill reaches all of them.
      chooseMade(marks)
      setNotice(added
        ? t.app.main.marked(added)
        : t.app.main.alreadyMarked)
    }).catch(() => setError(t.app.main.selectionNotMarked))
  }, [markText, selectedTargets, chooseMade, setError, setNotice, wordKeep])
  /** „Markieren“ at a selection: one Textmarker per selected line, as one command. */
  const markSelection = useCallback(() => {
    void selectedTargets()?.then(targets => {
      if (!targets) return
      const markers = targets.flatMap(target => bandMarkers(selectionBands(target.polygons), target.pageId, target.size.height, markerStyle))
      window.getSelection()?.removeAllRanges()
      if (!markers.length) return
      place('markText', { made: { kind: 'overlay', overlays: markers } })
    }).catch(() => setError(t.app.main.selectionNotHighlighted))
  }, [selectedTargets, markerStyle, place, setError])
  /** „Zeile/Wort ganz abdecken“: every area that cuts text grows over its lines and words, as one command. */
  const coverCutLines = useCallback(() => {
    void pending.cover().catch(() => setError(t.app.main.pageTextUnreadable))
  }, [pending, setError])
  useEffect(() => {
    if (repaired) focusOn(focusGoalOf({ kind: 'repaired' }, []))
  }, [repaired])
  const onApplyRedactions = async () => {
    const draft = session.draft
    if (!draft || redactionBusy || pageBusy) return
    setError(null)
    const outcome = await pending.apply()
    if (outcome.kind === 'applied') {
      mode.settle(outcome.newText.length ? 'text' : 'select', { select: outcome.newText[0]?.id ?? null })
      focusOn(focusGoalOf({ kind: 'applied', ids: outcome.newText.map(item => item.id) }, store.state.overlays))
    }
    else if (outcome.kind === 'failed' && session.draft === draft) setError(outcome.message ? plainProblem(outcome.message, t.app.main.nothingRedacted).text : t.app.main.redactionFailed)
  }

  return { addTextRedactions, redactSelection, markSelection, coverCutLines, onApplyRedactions }
}
