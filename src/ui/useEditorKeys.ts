// The editor's own keys (T29.3, entry `KEY_ORDER.editor`): Strg+F, undo and redo, Strg+A, Esc, and the arrows, Delete and
// Alt+Bild↓/Bild↑ for what is chosen. Dialogs and fields keep theirs.
import { flushSync } from 'react-dom'
import { reachesChosen } from '../core/keyOwner'
import type { DocumentSession } from '../core/documentSession'
import { arrowStep } from '../core/overlayGesture'
import type { ActionResult } from '../core/objectActions'
import type { PdfHandle } from '../core/pdf/loadPdf'
import { selectableItems, selectAll, selectedIds, type Selection } from '../core/selection'
import type { Workspace } from '../core/workspace'
import type { PageCarry } from './carryDrag'
import { focusLiftAgain } from './focusGoal'
import { KEY_ORDER, useKeys } from './keyRouter'
import { keepFocusOnPage, type HeldSelection } from './objectFocus'
import { selectionLayer } from './usePageSelection'

export interface EditorKeysScreen {
  workspace: Workspace<HeldSelection>
  pdf: PdfHandle | null
  busy: boolean
  pageBusy: boolean
  pageState: DocumentSession['pageView']
  sourceTextOpen: boolean
  pageManagerOpen: boolean
  cropActive: boolean
  lifted: boolean
  selection: Selection
  setSelection(selection: Selection): void
  pageCarry: PageCarry
  settle(result: ActionResult, via?: 'key'): void
  openSearch(): void
  visiblePageIndex(): number
  foilButton: { readonly current: HTMLButtonElement | null }
}

export function useEditorKeys(inputs: EditorKeysScreen) {
  const { workspace, pdf, busy, pageBusy, pageState, sourceTextOpen, pageManagerOpen, cropActive, lifted, selection, setSelection, pageCarry,
    settle, openSearch, visiblePageIndex, foilButton: foilButtonRef } = inputs
  const { store, mode, lift, objects } = workspace
  /** Strg+Z undoes, Strg+Umschalt+Z and Strg+Y redo. */
  const historyKey = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    event.preventDefault()
    if (key === 'y' || event.shiftKey) store.redo(); else store.undo()
  }
  // Global shortcuts. While a textarea is focused, it keeps its own editing
  // keys (Escape goes to the box's grip there, see TextboxView).
  useKeys('late', KEY_ORDER.editor, (event, owner) => {
      const target = event.target as HTMLElement
      if (owner.kind === 'dialog') return
      // In Text ändern, Strg+F searches like in the editor: the mode ends first (with its own questions).
      const find = pdf && !busy && !pageBusy && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f'
      if (sourceTextOpen && find) {
        event.preventDefault()
        openSearch()
        return
      }
      // Pages that could not be rebuilt: undo and redo stay, they lead back (T35.2).
      if (pageState.kind === 'failed' && !sourceTextOpen && !busy && owner.kind !== 'field' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        historyKey(event)
        return
      }
      if (sourceTextOpen || busy || pageBusy || (pageManagerOpen && cropActive)) return
      if (find) {
        event.preventDefault()
        openSearch()
        return
      }
      // A lifted foil is only looked at: Escape lays it back, nothing else edits.
      if (lifted) {
        if (event.key === 'Escape' && owner.kind !== 'field') {
          event.preventDefault()
          lift.land()
          // The banner goes with its button: the focus goes back to the way the foil was lifted.
          if (target.closest('.lift-banner') || target === document.body) focusLiftAgain(foilButtonRef.current)
        }
        return
      }
      const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey ? event.key.toLowerCase() : null
      // Strg+A selects everything on the page (T26.16); in the page's text it still selects the text.
      if (shortcut === 'a' && owner.kind !== 'field' && !target.closest('.textLayer, [role="toolbar"]')) {
        const own = target.closest<HTMLElement>('.pages .page[data-page-index]')
        const page = store.state.pages?.[own ? Number(own.dataset.pageIndex) : visiblePageIndex()]
        if (!page) return
        event.preventDefault()
        const items = selectableItems(store.state.overlays, store.state.redactions)
        const marksOnly = !items.some(item => item.pageId === page.id && item.layer === 'overlay')
        const layer = marksOnly || (selectionLayer(store, selection) === 'redaction' && selection.kind !== 'none') ? 'redaction' : 'overlay'
        mode.settle('select', { keep: layer === 'redaction' ? 'redact' : undefined })
        setSelection(selectAll(items, page.id, layer))
        return
      }
      if (owner.kind === 'field') return
      if (event.key === 'Escape') {
        // A grip or group frame goes with the selection: the focus stays on the page (T28.1). What stays drawn, a pin
        // or the object itself, keeps it.
        const page = reachesChosen(owner, selectedIds(selection)) ? target.closest('.pages .page') : null
        // The page's focus anchor depends on the tool, so the switch is drawn before the focus moves.
        flushSync(() => mode.settle('select', { select: null }))
        window.getSelection()?.removeAllRanges()
        if (page && !(target.isConnected && target === document.activeElement)) keepFocusOnPage(page)
        return
      }
      // Arrows, Delete and Alt+Bild↓/Bild↑ reach what is chosen while it, or its group's frame, has the focus: one intent each (T32.2).
      const chosenIds = selectedIds(selection)
      if (chosenIds.length && reachesChosen(owner, chosenIds)) {
        if (event.altKey && (event.key === 'PageDown' || event.key === 'PageUp')) {
          event.preventDefault()
          const next = objects.pageIndexOf(chosenIds) + (event.key === 'PageDown' ? 1 : -1)
          if (next >= 0 && next < (store.state.pages?.length ?? 0)) pageCarry.carry(chosenIds, next, { reveal: true })
          return
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault()
          settle(objects.remove(chosenIds), 'key')
          return
        }
        // Pending areas keep Ctrl/⌘ + arrow for the browser, as they did before T32.2.
        const step = objects.layerOf(chosenIds) === 'redaction' && (event.ctrlKey || event.metaKey) ? null : arrowStep(event)
        if (step) {
          event.preventDefault()
          objects.nudge(chosenIds, step)
          return
        }
      }
      if (event.ctrlKey || event.metaKey) historyKey(event)
  })
}
