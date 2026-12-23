import { useRef } from 'react'
import { t } from '../i18n'
import { useModalDialog } from './useModalDialog'

export interface ConfirmQuestion {
  title: string
  /** Names exactly what the decision is about, e.g. the draft with its date. */
  subject?: string
  message: string
  confirmLabel: string
  /** The other answer, when it does something of its own; otherwise „Abbrechen“. */
  cancelLabel?: string
  /** Confirming is the harmless way most people want: the focus starts there. */
  preferConfirm?: boolean
  /** The confirming action cannot be undone: shown in red. */
  danger?: boolean
}

export interface ConfirmRequest extends ConfirmQuestion {
  resolve: (confirmed: boolean) => void
}

/** A yes/no question in a modal dialog. Focus starts on „Abbrechen“ (unless `preferConfirm`) and returns to where it was. */
export function ConfirmDialog({ request }: { request: ConfirmRequest }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null), confirm = useRef<HTMLButtonElement>(null)
  useModalDialog(dialog, { first: () => (request.preferConfirm ? confirm : cancel).current?.focus(), back: opener => opener })
  return (
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-title" aria-describedby="confirm-message"
      onCancel={event => { event.preventDefault(); request.resolve(false) }}>
      <h2 id="confirm-title">{request.title}</h2>
      {request.subject && <p className="confirm-subject">{request.subject}</p>}
      <p id="confirm-message">{request.message}</p>
      <div className="confirm-actions">
        <button ref={cancel} type="button" onClick={() => request.resolve(false)}>{request.cancelLabel ?? t.common.cancel}</button>
        <button ref={confirm} type="button" className={request.danger ? 'confirm-danger' : 'confirm-primary'} onClick={() => request.resolve(true)}>
          {request.confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
