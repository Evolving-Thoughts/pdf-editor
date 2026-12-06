import { useEffect, useRef } from 'react'
import { SHORTCUT_GROUPS } from './shortcuts'
import type { SingleKeySetting } from './shortcutPreference'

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
        <h2 id="shortcuts-title">Tastenkürzel</h2>
        <button type="button" className="shortcuts-close" onClick={onClose}>Schließen</button>
      </div>
      <p id="shortcuts-intro">Kürzel wirken nicht, während du in ein Feld schreibst. Auf dem Mac gilt ⌘&nbsp;statt&nbsp;Strg.</p>
      <button ref={toggle} type="button" className="shortcuts-toggle" role="switch" aria-checked={setting.on} aria-label="Einzeltasten-Kürzel" aria-describedby="shortcuts-toggle-note"
        onClick={() => onSingleKeys(!setting.on)}>
        <span>Einzeltasten-Kürzel
          <small id="shortcuts-toggle-note">
            {setting.on ? 'Buchstaben wie T oder R wechseln das Werkzeug, aber nicht direkt nach einem Klick auf die Seite.' : 'Aus: Buchstaben wechseln kein Werkzeug.'} Strg-Kürzel, Enter und Pfeiltasten bleiben immer an.
          </small>
        </span>
        <i className="switch-track" aria-hidden="true" />
      </button>
      {setting.kept === 'session' && <p className="shortcuts-kept" role="status">Dieser Browser speichert die Einstellung nicht. Sie gilt bis zum Neuladen.</p>}
      <div className="shortcuts-tables">
        {SHORTCUT_GROUPS.map(group => (
          <table key={group.title} className="shortcuts-table">
            <caption>{group.title}</caption>
            <thead className="visually-hidden"><tr><th scope="col">Taste</th><th scope="col">Wirkung</th></tr></thead>
            <tbody>
              {group.rows.map(row => (
                <tr key={`${row.keys.join('+')}${row.sequence ? '-then' : ''}`} data-off={row.singleKey && !setting.on ? '' : undefined}>
                  <th scope="row">
                    {row.keys.map((key, index) => <span key={index}>{index > 0 && <span className="shortcuts-plus">{row.sequence ? 'dann' : '+'}</span>}<kbd>{key}</kbd></span>)}
                  </th>
                  <td>{row.label}{row.singleKey && !setting.on && <span className="shortcuts-off"> · aus</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </dialog>
  )
}
