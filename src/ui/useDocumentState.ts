import { useCallback, useState, useSyncExternalStore, type SetStateAction } from 'react'
import type { DocumentSession } from '../core/documentSession'

type Generation = Pick<DocumentSession, 'subscribe' | 'getVersion' | 'generation'>

/** State that belongs to one document (T34.1): it starts over at `initial` when another document takes over or the shown
 *  one closes, so nobody has to list it for a reset. An update counts for the document shown when it is made: work
 *  that started before the switch checks the generation itself. */
export function useDocumentState<T>(session: Generation, initial: T): [T, (next: SetStateAction<T>) => void] {
  const generation = useSyncExternalStore(session.subscribe, () => session.generation)
  const [held, setHeld] = useState({ generation, value: initial })
  const [first] = useState(initial)
  const value = held.generation === generation ? held.value : first
  const set = useCallback((next: SetStateAction<T>) => setHeld(current => {
    const now = session.generation, base = current.generation === now ? current.value : first
    return { generation: now, value: typeof next === 'function' ? (next as (value: T) => T)(base) : next }
  }), [first, session])
  return [value, set]
}

/** A value of one document kept outside rendering (like a ref): read as `initial` after Dokument wechseln. */
export function useDocumentRef<T>(session: Pick<DocumentSession, 'generation'>, initial: T) {
  const [ref] = useState(() => {
    let held = { generation: session.generation, value: initial }
    return {
      get current(): T { return held.generation === session.generation ? held.value : initial },
      set current(value: T) { held = { generation: session.generation, value } },
    }
  })
  return ref
}
