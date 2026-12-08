import { useContext } from 'react'
import type { HelpTopic } from '../core/help'
import { OpenHelpContext } from './helpContext'
import { helpTitle } from './helpContent'
import { useHelpWording } from './device'
import { Icon } from './Icon'
import { t } from '../i18n'

/** „Mehr dazu“ that goes on into the help (T26.17). In a modal dialog the help would lie under it: the dialog is cancelled
 *  first (like Esc), and the help opens once it is gone. */
export function HelpLink({ topic }: { topic: HelpTopic }) {
  const openHelp = useContext(OpenHelpContext)
  const wording = useHelpWording()
  return (
    <button type="button" className="help-link" data-help-topic={topic} onClick={event => {
      const dialog = event.currentTarget.closest('dialog')
      if (dialog?.matches(':modal')) {
        const cancel = new Event('cancel', { cancelable: true })
        dialog.dispatchEvent(cancel)
        if (!cancel.defaultPrevented && dialog.open) dialog.close()
        requestAnimationFrame(() => openHelp(topic))
        return
      }
      openHelp(topic)
    }}>
      <Icon name="help" size={16} />{t.app.help.moreInHelp(helpTitle(topic, wording))}
    </button>
  )
}
