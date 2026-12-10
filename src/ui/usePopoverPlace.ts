import { useLayoutEffect, useRef } from 'react'

/** Keeps a popover inside the workspace: shifted in from either side edge, above the trigger when there is no room below. */
export function usePopoverPlace(open: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const popover = ref.current
    if (!open || !popover) return
    const area = popover.closest('.workspace')?.getBoundingClientRect() ?? document.documentElement.getBoundingClientRect()
    const box = popover.getBoundingClientRect()
    const overflow = box.right - (Math.min(area.right, window.innerWidth) - 8)
    const left = Math.max(area.left, 0) + 8
    const shift = box.left - Math.max(0, overflow) < left ? left - box.left : -Math.max(0, overflow)
    if (shift) popover.style.translate = `${shift}px 0`
    if (box.bottom > Math.min(area.bottom, window.innerHeight) - 8) popover.dataset.side = 'top'
  }, [open])
  return ref
}
