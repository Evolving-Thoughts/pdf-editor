// One-item forms of the app's batch commands and small lookups, kept for the tests that read better with them; the app itself
// always goes through the batch forms.
import type { Command } from '../../src/core/commands'
import type { EditorState, Overlay, PageRect } from '../../src/core/model'
import { deletePages, rotatePages } from '../../src/core/pages'
import type { PreflightReport } from '../../src/core/pdf/preflight'
import { selectedIds, toggleItems, type Selectable, type Selection } from '../../src/core/selection'
import { sourceRevisions } from '../../src/core/sourceText/revision'

export const deletePage = (state: EditorState, id: string): Command => deletePages(state, [id])
export const rotatePage = (state: EditorState, id: string, clockwise: boolean): Command => rotatePages(state, [id], clockwise)
export const sourceRevision = (state: EditorState, pageId: string, bytes: ArrayBuffer, touched?: readonly PageRect[]): Command =>
  sourceRevisions(state, [{ pageId, bytes, touched }])
export const toggleSelected = (selection: Selection, id: string, lookup: (id: string) => Selectable | undefined): Selection =>
  toggleItems(selection, [id], lookup)
export const selectionCount = (selection: Selection) => selectedIds(selection).length
/** The overlay's current page position, or -1 when its page is not in this state. */
export const overlayPageIndex = (state: EditorState, overlay: Overlay) => state.pages?.findIndex(page => page.id === overlay.pageId) ?? -1
export const needsConfirmation = (report: PreflightReport) => report.assessments.filter(item => item.decision === 'confirm')
