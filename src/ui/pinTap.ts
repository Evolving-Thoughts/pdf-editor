// Taps near comment pins on touch (T27.1).
import type { Tool } from './tools'

/**
 * A touch beside the pin as seen while commenting (T27.1): it sets a new pin instead of opening this one. The browser moves
 * a tap near a button onto the button (touch adjustment), so the press's own point decides, not the element it reached.
 */
export function besideSeenPin(event: { pointerType: string; clientX: number; clientY: number }, pin: Element, tool: Tool): boolean {
  if (tool !== 'comment' || event.pointerType !== 'touch') return false
  const box = pin.getBoundingClientRect()
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
}

/**
 * The click that ends a press which already did its work (T27.1: a touch that set a comment). The browser moves a tap onto a
 * button near by (touch adjustment), so that click could reach the note that just opened – „Löschen“ – or a neighbour pin.
 * Only this press's click is taken: the next press ends the wait.
 */
export function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    stop()
  }
  const stop = () => {
    window.removeEventListener('click', swallow, true)
    window.removeEventListener('pointerdown', stop, true)
  }
  window.addEventListener('click', swallow, true)
  window.addEventListener('pointerdown', stop, true)
}
