import { keyRouter, KEY_ORDER } from './keyRouter'

let pending: (() => void) | null = null

/**
 * Focuses an element that a view switch is still bringing in (T27.8): at once if it is there, else as soon as it is added or shown.
 * How long that takes depends on the PDF worker, not on frames, so there is no limit; the person's next press or key ends
 * the wait instead, and so does the next request.
 */
export function focusWhenShown(find: () => HTMLElement | null, options?: FocusOptions) {
  pending?.()
  const now = find()
  if (now) { now.focus(options); return }
  const observer = new MutationObserver(() => {
    const element = find()
    if (element) { stop(); element.focus(options) }
  })
  const stop = () => {
    observer.disconnect()
    window.removeEventListener('pointerdown', stop, true)
    stopKeys()
    if (pending === stop) pending = null
  }
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'inert'] })
  window.addEventListener('pointerdown', stop, true)
  const stopKeys = keyRouter.add({ phase: 'early', order: KEY_ORDER.wait, handle: () => { stop() } })
  pending = stop
}
