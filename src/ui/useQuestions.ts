// The questions the app asks and waits for: a confirmation, and the password of an encrypted PDF. Each holds one open
// request; a new one answers the one before (a confirmation with no, a password with none).
import { useCallback, useRef, useState } from 'react'
import type { ConfirmQuestion, ConfirmRequest } from './ConfirmDialog'
import type { PasswordRequest } from './PasswordDialog'

export function useConfirm() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null)
  const pending = useRef<ConfirmRequest | null>(null)
  const ask = useCallback((question: ConfirmQuestion) => new Promise<boolean>(resolve => {
    pending.current?.resolve(false)
    const next: ConfirmRequest = { ...question, resolve: confirmed => {
      if (pending.current === next) { pending.current = null; setRequest(null) }
      resolve(confirmed)
    } }
    pending.current = next
    setRequest(next)
  }), [])
  /** Answers an open question with no. */
  const cancel = useCallback(() => pending.current?.resolve(false), [])
  return { request, ask, cancel }
}

export function usePasswordRequest() {
  const [request, setRequest] = useState<PasswordRequest | null>(null)
  const pending = useRef<((password: string | null) => void) | null>(null)
  /** Rises with every request, so the dialog starts over for a wrong password too. */
  const [epoch, setEpoch] = useState(0)
  const ask = useCallback((fileName: string, problem: string | null) => new Promise<string | null>((resolve) => {
    const finish = (value: string | null) => {
      pending.current = null
      setRequest(null)
      resolve(value)
    }
    pending.current = finish
    setEpoch(value => value + 1)
    setRequest({ fileName, error: problem, resolve: finish })
  }), [])
  /** Ends an open request as if cancelled. */
  const cancel = useCallback(() => pending.current?.(null), [])
  return { request, epoch, ask, cancel }
}
