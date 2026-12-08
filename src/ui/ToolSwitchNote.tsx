import type { ToolHint } from '../core/editorMode'
import { heldText, switchedText, undoName } from './toolKeyHint'
import { usePhoneLayout } from './device'
import { t } from '../i18n'

/** „Rechteck gewählt · Rückgängig“ after a tool key, or why a letter switched nothing (T26.5).
 *  The status region exists before its text arrives, so the text is announced; it never takes the focus. */
export function ToolSwitchNote({ hint, onUndo }: { hint: ToolHint; onUndo: () => void }) {
  const phone = usePhoneLayout()
  return (
    <div className="tool-switch-note" role="status" data-visible={hint.kind === 'none' ? undefined : ''}>
      {hint.kind === 'switched' && <>
        <span>{switchedText(hint.to, phone)}</span>
        <span className="tool-switch-dot" aria-hidden="true">·</span>
        <button type="button" aria-label={undoName(hint.from, phone)} onClick={onUndo}>{t.app.toolNote.undo}</button>
      </>}
      {hint.kind === 'held' && <span>{heldText()}</span>}
    </div>
  )
}
