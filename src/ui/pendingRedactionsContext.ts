import { createContext, useContext } from 'react'
import type { PendingRedactions } from '../core/pendingRedactions'

/** The pending redactions of the open document: views send their intents here (T29.2). */
export const PendingRedactionsContext = createContext<PendingRedactions | null>(null)

export function usePendingRedactions(): PendingRedactions {
  const pending = useContext(PendingRedactionsContext)
  if (!pending) throw new Error('PendingRedactionsContext fehlt.')
  return pending
}
