import { useEffect, useState, useSyncExternalStore } from 'react'
import { CustomStamps } from '../core/customStamps'
import { useVaultContext } from './vaultContext'

/** Own stamps (T39.1): sealed in the vault while it is open; without it they last until the tab closes. */
export function useCustomStamps() {
  const { vault, moved } = useVaultContext()
  useSyncExternalStore(vault.subscribe, vault.getVersion)
  const handle = vault.handle
  const [shelf] = useState(() => new CustomStamps(fresh => vault.ready(fresh)))
  const stamps = useSyncExternalStore(shelf.subscribe, shelf.getStamps)
  useEffect(() => { void shelf.refresh(handle) }, [shelf, handle, moved])
  return { stamps, store: shelf.store }
}
