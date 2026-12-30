import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { VaultSession } from '../core/vault/vault'
import { t } from '../i18n'
import { Icon } from './Icon'
import { useModalDialog } from './useModalDialog'

const MIN_VAULT_PASSWORD = 8
/** After this long without an answer the dialog says what to do if no passkey dialog came up. */
const PASSKEY_SILENT_MS = 4000
/** Only Safari deletes a site's data after a week; elsewhere the warning would only confuse. */
const inSafari = () => navigator.vendor.startsWith('Apple')

interface VaultDialogProps {
  vault: VaultSession
  purpose: 'setup' | 'unlock'
  /** False where the browser says a passkey cannot give a key: the password is offered from the start. */
  passkeyKey: boolean | undefined
  onDone: (open: boolean) => void
  /** „Tresor zurücksetzen …“: asks, deletes, and the dialog then sets up anew. */
  onReset: () => void
}

/** Sets up the vault (passkey, password only where a passkey cannot give a key) or unlocks it (T39.1). */
export function VaultDialog({ vault, purpose, passkeyKey, onDone, onReset }: VaultDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useSyncExternalStore(vault.subscribe, vault.getVersion)
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [formProblem, setFormProblem] = useState<string | null>(null)
  /** Chosen where the passkey failed or its dialog does not come up. */
  const [passwordChosen, setPasswordChosen] = useState(false)
  useModalDialog(dialog)
  const { state } = vault
  useEffect(() => { if (state.kind === 'open') onDone(true) }, [state.kind, onDone])

  const setup = state.kind === 'none' || (state.kind === 'failed' && state.method === null) || (state.kind === 'unlocking' && state.setup) || (state.kind === 'checking' && purpose === 'setup')
  const busy = state.kind === 'unlocking' || state.kind === 'checking'
  const failed = state.kind === 'failed' ? state.reason : null
  const method = state.kind === 'locked' || state.kind === 'unlocking' || state.kind === 'open' || state.kind === 'failed' ? state.method : null
  // A password where the browser cannot derive a key from a passkey (said beforehand or found out when trying).
  const withPassword = setup ? passwordChosen || passkeyKey === false || failed === 'noPrf' || failed === 'unsupported' || (busy && method === 'password') : method === 'password'
  // While setting up, „no key from a passkey“ is said with the password form it leads to.
  const toPassword = setup && (failed === 'noPrf' || failed === 'unsupported')
  const problem = formProblem ?? (failed && !toPassword && !passwordChosen ? t.vault.problem[failed] : null)
  const close = () => {
    if (state.kind === 'failed') vault.acknowledge()
    if (state.kind === 'unlocking') vault.lock()
    onDone(false)
  }

  const mayTakePassword = setup && !withPassword && ((busy && method === 'passkey') || (failed !== null && failed !== 'storage'))
  const asking = setup && busy && method === 'passkey'
  const [silent, setSilent] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setSilent(true), PASSKEY_SILENT_MS)
    return () => { clearTimeout(timer); setSilent(false) }
  }, [asking])
  const takePassword = () => {
    if (state.kind === 'unlocking') vault.lock()
    else vault.acknowledge()
    setPasswordChosen(true)
  }

  const submit = () => {
    setFormProblem(null)
    if (!setup) { void vault.unlock(withPassword ? password : undefined).then(() => setPassword('')); return }
    if (!withPassword) { void vault.setUpWithPasskey(); return }
    if (password.length < MIN_VAULT_PASSWORD) { setFormProblem(t.vault.passwordShort); return }
    if (password !== repeat) { setFormProblem(t.vault.passwordMismatch); return }
    void vault.setUpWithPassword(password).then(() => { setPassword(''); setRepeat('') })
  }

  return (
    <dialog ref={dialog} className="password-dialog vault-dialog" aria-labelledby="vault-title" aria-busy={busy || undefined}
      onCancel={event => { event.preventDefault(); close() }}>
      <form onSubmit={event => { event.preventDefault(); submit() }}>
        <h2 id="vault-title"><Icon name="lock" size={20} />{setup ? t.vault.setupTitle : t.vault.unlockTitle}</h2>
        <p>{setup ? (withPassword ? (passwordChosen ? t.vault.setupLeadChosen : t.vault.setupLeadPassword) : t.vault.setupLead) : t.vault.unlockLead}</p>
        {setup && <p className="password-warning">{withPassword ? t.vault.lossPassword : t.vault.lossPasskey}</p>}
        {setup && inSafari() && <p className="vault-hint">{t.vault.safari}</p>}
        {toPassword && <p role="alert">{t.vault.problem[failed]}</p>}
        {withPassword && <>
          <label>
            {t.vault.passwordLabel}
            <input autoFocus type="password" name="vault-password" autoComplete={setup ? 'new-password' : 'current-password'}
              value={password} onChange={event => setPassword(event.target.value)} disabled={busy} aria-describedby={setup ? 'vault-hint' : undefined} />
          </label>
          {setup && <>
            <p id="vault-hint" className="vault-hint">{t.vault.passwordHint}</p>
            <label>
              {t.vault.passwordRepeat}
              <input type="password" name="vault-repeat" autoComplete="new-password" value={repeat} onChange={event => setRepeat(event.target.value)} disabled={busy} />
            </label>
          </>}
        </>}
        {problem && <p role="alert" className="vault-problem">{problem}</p>}
        {busy && <p role="status">{asking && silent ? t.vault.passkeySilent : setup ? t.vault.settingUp : t.vault.unlocking}</p>}
        {mayTakePassword && <button type="button" className="vault-reset" onClick={takePassword}>{t.vault.passwordInstead}</button>}
        <div className="password-actions">
          <button type="button" onClick={close}>{setup ? t.vault.notNow : t.vault.cancel}</button>
          <button type="submit" className="vault-go" disabled={busy}>
            {setup ? (withPassword ? t.vault.withPassword : t.vault.withPasskey) : (withPassword ? t.vault.unlockPassword : t.vault.unlockPasskey)}
          </button>
        </div>
        {setup ? <p className="vault-hint">{t.vault.without}</p>
          : <button type="button" className="vault-reset" onClick={onReset} disabled={busy}>{t.vault.reset}</button>}
      </form>
    </dialog>
  )
}
