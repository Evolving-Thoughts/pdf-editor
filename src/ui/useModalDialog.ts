import { useEffectEvent, useLayoutEffect, type RefObject } from 'react'

interface ModalFocus {
  /** Where the focus starts once the dialog is open (else the browser's choice). */
  first?: (dialog: HTMLDialogElement) => void
  /** Where it goes back to once the dialog is gone (`opener`: what had it before, if still there); else the browser gives it to
   *  `opener` itself. */
  back?: (opener: HTMLElement | null) => HTMLElement | null | undefined
}

/**
 * A modal dialog that is open exactly while it is shown (T37). It opens when it appears and closes, with the focus given back,
 * in the same commit that takes it away. Closed in a passive effect instead, that came a task later: the dialog was already
 * gone, the person could already click or double-click into the page, and then the focus was taken back to the opener.
 */
export function useModalDialog(dialog: RefObject<HTMLDialogElement | null>, focus: ModalFocus = {}) {
  const first = useEffectEvent((element: HTMLDialogElement) => focus.first?.(element))
  const back = useEffectEvent((opener: HTMLElement | null) => focus.back ? (focus.back(opener) ?? null) : undefined)
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.showModal()
    first(element)
    return () => {
      element.close()
      const target = back(opener?.isConnected ? opener : null)
      target?.focus()
    }
  }, [dialog])
}
