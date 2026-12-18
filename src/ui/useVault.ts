import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { LeftoverSession } from '../core/vault/leftovers'
import { browserLegacyPorts } from '../core/vault/legacy'
import { browserPasskey, prfSupport } from '../core/vault/passkey'
import { broadcastVaultSignal, keepStorage, VaultSession } from '../core/vault/vault'
import { openVaultDb } from '../core/vault/vaultDb'
import { exposeSavedDrafts } from './devHooks'

/** What the vault dialog is asked for: set up a vault, or open the existing one. */
export type VaultAsk = { purpose: 'setup' | 'unlock'; resolve: (open: boolean) => void }

/** The vault of this tab (T39.1), the old unencrypted data, and the dialog that sets up or unlocks. */
export function useVault() {
  const [vault] = useState(() => new VaultSession({ open: () => openVaultDb(), passkey: browserPasskey('PDF-Editor'), signal: broadcastVaultSignal(), keepStorage }))
  const [leftovers] = useState(() => new LeftoverSession(browserLegacyPorts()))
  useSyncExternalStore(vault.subscribe, vault.getVersion)
  useSyncExternalStore(leftovers.subscribe, leftovers.getVersion)
  /** False only where the browser says it cannot derive a key from a passkey: then the password is the way. */
  const [passkeyKey, setPasskeyKey] = useState<boolean | undefined>(undefined)
  useEffect(() => {
    void vault.start()
    void leftovers.check()
    void prfSupport().then(setPasskeyKey)
    const stopHook = exposeSavedDrafts(vault)
    const stop = vault.connect()
    return () => { stop(); stopHook() }
  }, [vault, leftovers])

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

  return { vault, leftovers, ask, requestVault, passkeyKey }
}
