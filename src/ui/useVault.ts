import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { LeftoverSession } from '../core/vault/leftovers'
import { prfSupport } from '../core/vault/passkey'
import type { VaultSession } from '../core/vault/vault'

/** What the vault dialog is asked for: set up a vault, or open the existing one. */
type VaultAsk = { purpose: 'setup' | 'unlock'; resolve: (open: boolean) => void }

/** The vault of this tab (T39.1), the old unencrypted data, and the dialog that sets up or unlocks. */
export function useVault({ vault, leftovers }: { vault: VaultSession; leftovers: LeftoverSession }) {
  useSyncExternalStore(vault.subscribe, vault.getVersion)
  useSyncExternalStore(leftovers.subscribe, leftovers.getVersion)
  /** False only where the browser says it cannot derive a key from a passkey: then the password is the way. */
  const [passkeyKey, setPasskeyKey] = useState<boolean | undefined>(undefined)
  useEffect(() => { void prfSupport().then(setPasskeyKey) }, [])

  // Opened: old unencrypted data moves in, once per opening (a failed entry is named, not tried again and again).
  const movedFor = useRef<string | null>(null)
  const handle = vault.handle
  useEffect(() => {
    if (!handle || leftovers.state.kind !== 'present' || movedFor.current === handle.id) return
    movedFor.current = handle.id
    void leftovers.encrypt(handle)
  }, [handle, leftovers, leftovers.state])
  useEffect(() => { if (!handle) movedFor.current = null }, [handle])

  const [ask, setAsk] = useState<VaultAsk | null>(null)
  const pending = useRef<VaultAsk | null>(null)
  /** Opens the dialog unless the vault is open; resolves with whether it is open afterwards. */
  const requestVault = useCallback((): Promise<boolean> => {
    if (vault.state.kind === 'open') return Promise.resolve(true)
    pending.current?.resolve(false)
    return new Promise<boolean>(resolve => {
      const purpose = vault.state.kind === 'none' || (vault.state.kind === 'failed' && vault.state.method === null) ? 'setup' : 'unlock'
      const request: VaultAsk = { purpose, resolve: open => {
        if (pending.current === request) { pending.current = null; setAsk(null) }
        resolve(open)
      } }
      pending.current = request
      setAsk(request)
    })
  }, [vault])

  /** Closes the dialog as if cancelled. */
  const cancelVaultAsk = useCallback(() => pending.current?.resolve(false), [])

  return { vault, leftovers, ask, requestVault, cancelVaultAsk, passkeyKey }
}
