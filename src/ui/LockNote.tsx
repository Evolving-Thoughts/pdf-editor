import { Icon } from './Icon'
import { LOCK_NOTICE_TEXT } from './lockNotice'

/** The quiet hint after an edit first locks a paragraph for „Text ändern“ (T28.4), in the place and colours of the note after a
 *  tool key. The status region is there before its text, so the text is announced; it never takes the focus. */
export function LockNote({ shown, onMore, onClose }: { shown: boolean; onMore: () => void; onClose: () => void }) {
  return (
    <div className="tool-switch-note lock-note" role="status" data-visible={shown ? '' : undefined}>
      {shown && <>
        <span>{LOCK_NOTICE_TEXT}</span>
        <button type="button" onClick={onMore}>Mehr dazu</button>
        <button type="button" className="lock-note-close" aria-label="Hinweis zur Sperre schließen" onClick={onClose}><Icon name="close" size={16} /></button>
      </>}
    </div>
  )
}
