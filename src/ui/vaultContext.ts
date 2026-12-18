import { createContext, useContext } from 'react'
import type { VaultSession } from '../core/vault/vault'

/** The vault of this tab (T39.1), for parts that keep something in it deep in the tree (own stamps, own details).
 *  `moved` rises when old data was moved into it, so what was read before is read again. */
export const VaultContext = createContext<{ vault: VaultSession; moved: number } | null>(null)

export function useVaultContext() {
  const value = useContext(VaultContext)
  if (!value) throw new Error('VaultContext missing')
  return value
}
