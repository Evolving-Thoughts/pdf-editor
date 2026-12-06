import { HELD_TEXT, undoName, type ToolKeyHint } from './toolKeyHint'

/** „Rechteck gewählt · Rückgängig“ after a tool key, or why a letter switched nothing (T26.5).
 *  The status region exists before its text arrives, so the text is announced; it never takes the focus. */
export function ToolSwitchNote({ hint, onUndo }: { hint: ToolKeyHint; onUndo: () => void }) {
  return (
    <div className="tool-switch-note" role="status" data-visible={hint.kind === 'none' ? undefined : ''}>
      {hint.kind === 'switched' && <>
        <span>{hint.text}</span>
        <span className="tool-switch-dot" aria-hidden="true">·</span>
        <button type="button" aria-label={undoName(hint.from)} onClick={onUndo}>Rückgängig</button>
      </>}
      {hint.kind === 'held' && <span>{HELD_TEXT}</span>}
    </div>
  )
}
