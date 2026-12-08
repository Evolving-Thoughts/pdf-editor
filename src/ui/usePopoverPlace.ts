import { useLayoutEffect, useRef } from 'react'

/** Keeps a popover inside the workspace: shifted left at the right edge, above the trigger when there is no room below. */
export function usePopoverPlace(open: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const popover = ref.current
    if (!open || !popover) return
    const area = popover.closest('.workspace')?.getBoundingClientRect() ?? document.documentElement.getBoundingClientRect()
    const box = popover.getBoundingClientRect()
    const overflow = box.right - (Math.min(area.right, window.innerWidth) - 8)
    if (overflow > 0) popover.style.left = `${Math.min(0, -overflow)}px`
    if (box.bottom > Math.min(area.bottom, window.innerHeight) - 8) popover.dataset.side = 'top'
  }, [open])
  return ref
}
