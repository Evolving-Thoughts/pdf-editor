import { Icon } from './Icon'
import { lockNoticeText } from './lockNotice'
import { t } from '../i18n'

/** The quiet hint after an edit first locks a paragraph for „Text ändern“ (T28.4), in the place and colours of the note after a
 *  tool key. The status region is there before its text, so the text is announced; it never takes the focus. */
export function LockNote({ shown, onMore, onClose }: { shown: boolean; onMore: () => void; onClose: () => void }) {
  return (
    <div className="tool-switch-note lock-note" role="status" data-visible={shown ? '' : undefined}>
      {shown && <>
        <span>{lockNoticeText()}</span>
        <button type="button" onClick={onMore}>{t.common.moreAbout}</button>
        <button type="button" className="lock-note-close" aria-label={t.app.lockNote.close} onClick={onClose}><Icon name="close" size={16} /></button>
      </>}
    </div>
  )
}
