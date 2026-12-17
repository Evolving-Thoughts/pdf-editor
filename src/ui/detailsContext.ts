import { createContext, useState } from 'react'
import type { Detail } from '../core/profile'

/** The own details while the vault is open (T39.3); empty otherwise, and then nothing is offered. */
export const DetailsContext = createContext<readonly Detail[]>([])

/** Whether the focus is in an element or its suggestions: focus moving between them does not count as leaving. */
export function useFocusWithin() {
  const [within, setWithin] = useState(false)
  return [within, {
    onFocus: () => setWithin(true),
    onBlur: (event: React.FocusEvent<HTMLElement>) => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setWithin(false)
    },
  }] as const
}
