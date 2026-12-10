import { useEffect, useRef } from 'react'
import { t } from '../i18n'

export interface ConfirmQuestion {
  title: string
  /** Names exactly what the decision is about, e.g. the draft with its date. */
  subject?: string
  message: string
  confirmLabel: string
  /** The confirming action cannot be undone: shown in red. */
  danger?: boolean
}

export interface ConfirmRequest extends ConfirmQuestion {
  resolve: (confirmed: boolean) => void
}

/** A yes/no question in a modal dialog. Focus starts on „Abbrechen“ and returns to where it was. */
export function ConfirmDialog({ request }: { request: ConfirmRequest }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const element = dialog.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element?.showModal()
    cancel.current?.focus()
    return () => {
      element?.close()
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  return (
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-message"
      onCancel={event => { event.preventDefault(); request.resolve(false) }}>
      <h2 id="confirm-title">{request.title}</h2>
      {request.subject && <p className="confirm-subject">{request.subject}</p>}
      <p id="confirm-message">{request.message}</p>
      <div className="confirm-actions">
        <button ref={cancel} type="button" onClick={() => request.resolve(false)}>{t.common.cancel}</button>
        <button type="button" className={request.danger ? 'confirm-danger' : 'confirm-primary'} onClick={() => request.resolve(true)}>
          {request.confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
