// The export dialog from the screen: open or not, its flow (check, prepare, deliver), and the ways out of it that lead back
// into the document (a text issue to fix, the repair of a redaction just applied).
import { useCallback, useState } from 'react'
import { focusGoalOf } from '../core/focusGoal'
import type { TextIssue } from '../core/pdf/preflight'
import type { Workspace } from '../core/workspace'
import { focusIfLost } from './focusGoal'
import type { HeldSelection } from './objectFocus'
import { useExportFlow } from './useExportFlow'

export function useExportDialog(workspace: Workspace<HeldSelection>, pageBusy: boolean) {
  const { store, session, views, mode, viewport, pending } = workspace
  const [open, setOpen] = useState(false)
  const flow = useExportFlow(store, session, pageBusy)
  const show = useCallback(() => setOpen(true), [])
  const cancel = useCallback(() => {
    setOpen(false)
    focusIfLost(focusGoalOf({ kind: 'exportClosed' }, []))
  }, [])
  const jumpToIssue = useCallback((issue: TextIssue) => {
    setOpen(false)
    views.showDocument()
    mode.settle('select', { select: issue.overlayId })
    viewport.revealPage(issue.pageIndex, 'center')
  }, [mode, viewport, views])
  // Undo the redaction just applied; the pending redactions cover the cut words once the restored pages show.
  const repairRedaction = useCallback(() => {
    setOpen(false)
    pending.repair()
  }, [pending])
  return { open, show, cancel, jumpToIssue, repairRedaction, ...flow }
}
