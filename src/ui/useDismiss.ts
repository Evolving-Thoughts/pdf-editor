import { useEffect, useRef, type RefObject } from 'react'

/** Closes a popover on a pointer press outside its wrapper; a question it asked in a modal dialog leaves it open. */
export function useDismiss(open: boolean, wrapRef: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const wrap = wrapRef.current
      const target = event.target as Node
      if (wrap?.contains(target)) return
      const dialog = target instanceof Element ? target.closest('dialog[open]') : null
      if (dialog && !dialog.contains(wrap)) return
      close()
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [open, wrapRef, close])
}

/**
 * Focus for a popover that moves focus inside when it opens: back to its trigger,
 * or, where the trigger is not shown (phone tab bar), to whatever opened it.
 */
export function useFocusBack(open: boolean, trigger: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) opener.current = document.activeElement
  }, [open])
  return () => {
    const button = trigger.current
    const target = button && button.offsetParent !== null ? button : opener.current
    target?.focus()
  }
}
