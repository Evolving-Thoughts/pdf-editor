import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
export interface PasswordRequest {
  fileName: string
  error: string | null
  resolve: (password: string | null) => void
}
/** `documentOpen`: only then is there a state that stays open when the person cancels. */
export function PasswordDialog({ request, documentOpen }: { request: PasswordRequest; documentOpen: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [password, setPassword] = useState('')
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="password-dialog"
      aria-labelledby="password-title"
      onCancel={(event) => {
        event.preventDefault()
        request.resolve(null)
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          request.resolve(password)
          setPassword('')
        }}
      >
        <h2 id="password-title">{t.pages.password.title}</h2>
        <p>
          {documentOpen
            ? t.pages.password.needsKept(request.fileName)
            : t.pages.password.needs(request.fileName)}
        </p>
        <p className="password-warning">
          {t.pages.password.warningBefore}<strong>{t.pages.password.warningStrong}</strong>{t.pages.password.warningAfter}
        </p>
        <label>
          {t.pages.password.label}
          <input
            autoFocus
            type="password"
            autoComplete="off"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {request.error && <p role="alert">{request.error}</p>}
        <div className="password-actions">
          <button type="button" onClick={() => request.resolve(null)}>
            {t.common.cancel}
          </button>
          <button type="submit">{t.pages.password.open}</button>
        </div>
      </form>
    </dialog>
  )
}
