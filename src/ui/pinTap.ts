// Taps near comment pins on touch (T27.1).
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
