import { useLayoutEffect, useRef, type RefObject } from 'react'
import { listPlace } from '../core/barPosition'

/** Keeps a popover inside the workspace: shifted in from either side edge, above the trigger when there is no room below.
 *  With `clearOf` (the frame of a group whose floating bar holds the trigger) it opens where it covers none of the group. */
export function usePopoverPlace(open: boolean, clearOf?: RefObject<HTMLElement | null>) {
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
    const group = clearOf?.current, bar = popover.closest<HTMLElement>('.floating-bar'), trigger = popover.previousElementSibling
    if (!group || !bar || !trigger) return
    // The bar stays inside the visible page area (FloatingBar), and so does its list.
    const pages = group.closest('.pages')?.getBoundingClientRect()
    const room = { left: Math.max(0, pages?.left ?? 0), top: Math.max(0, pages?.top ?? 0),
      right: Math.min(window.innerWidth, pages?.right ?? window.innerWidth), bottom: Math.min(window.innerHeight, pages?.bottom ?? window.innerHeight) }
    const place = listPlace(bar.getBoundingClientRect(), trigger.getBoundingClientRect(), group.getBoundingClientRect(),
      { width: popover.offsetWidth, height: popover.offsetHeight }, room)
    if (place.side === 'top') popover.dataset.side = 'top'
    else delete popover.dataset.side
    if (place.shift !== null) popover.style.translate = `${place.shift}px 0`
  }, [open, clearOf])
  return ref
}
