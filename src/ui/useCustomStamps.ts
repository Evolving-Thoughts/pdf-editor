import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { parseCustomStamps, serializeCustomStamps, type StampDesign } from '../core/stamps'
import { readItem, writeItem } from '../core/vault/items'
import { useVaultContext } from './vaultContext'

/** How storing own stamps went: kept in the vault, kept only for this visit (no open vault), or refused. */
export type StampKeep = 'kept' | 'visit' | 'failed'

/** Own stamps (T39.1): sealed in the vault while it is open; without it they last until the tab closes. */
export function useCustomStamps() {
  const { vault, moved } = useVaultContext()
  useSyncExternalStore(vault.subscribe, vault.getVersion)
  const handle = vault.handle
  const [stamps, setStamps] = useState<StampDesign[]>([])
  useEffect(() => {
    if (!handle) return
    let current = true
    readItem(handle, 'stamps').then(text => { if (current) setStamps(parseCustomStamps(text)) }, () => undefined)
    return () => { current = false }
  }, [handle, moved])
  const store = useCallback(async (next: StampDesign[]): Promise<StampKeep> => {
    setStamps(next)
    if (!handle) return 'visit'
    try {
      await writeItem(handle, 'stamps', serializeCustomStamps(next))
      return 'kept'
    } catch {
      return 'failed'
    }
  }, [handle])
  return { stamps, store }
}
