import { useEffect, useRef } from 'react'
import { ShortcutTables } from './ShortcutTables'
import type { SingleKeySetting } from './shortcutPreference'
import { t } from '../i18n'

/** „Tastenkürzel“: every key in one table, and the switch for single-letter keys. Focus returns to where it was. */
export function ShortcutsDialog({ setting, onSingleKeys, onClose }: {
  setting: SingleKeySetting
  onSingleKeys: (on: boolean) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const element = dialog.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.showModal()
    toggle.current?.focus()
    return () => {
      element?.close()
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  return (
    <dialog ref={dialog} className="shortcuts-dialog" aria-labelledby="shortcuts-title" aria-describedby="shortcuts-intro"
      onCancel={event => { event.preventDefault(); onClose() }}>
      <div className="shortcuts-head">
        <h2 id="shortcuts-title">{t.app.shortcuts.title}</h2>
        <button type="button" className="shortcuts-close" onClick={onClose}>{t.common.close}</button>
      </div>
      <p id="shortcuts-intro">{t.app.shortcuts.intro}</p>
      <button ref={toggle} type="button" className="shortcuts-toggle" role="switch" aria-checked={setting.on} aria-label={t.app.shortcuts.singleKeys} aria-describedby="shortcuts-toggle-note"
        onClick={() => onSingleKeys(!setting.on)}>
        <span>{t.app.shortcuts.singleKeys}
          <small id="shortcuts-toggle-note">
            {setting.on ? t.app.shortcuts.singleKeysOn : t.app.shortcuts.singleKeysOff}{t.app.shortcuts.alwaysOn}
          </small>
        </span>
        <i className="switch-track" aria-hidden="true" />
      </button>
      {setting.kept === 'session' && <p className="shortcuts-kept" role="status">{t.app.shortcuts.sessionOnly}</p>}
      <ShortcutTables singleKeys={setting.on} />
    </dialog>
  )
}
