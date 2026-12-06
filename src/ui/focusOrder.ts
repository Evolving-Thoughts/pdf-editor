const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])'

const reachable = (element: HTMLElement) =>
  element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[inert], [hidden], [aria-hidden="true"]') &&
  element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'

/**
 * The element Tab would reach after `from` in document order, skipping `skip`
 * (a popover that lives elsewhere in the DOM but belongs right after `from`).
 */
export function nextInTabOrder(from: HTMLElement, skip?: HTMLElement | null): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(TABBABLE)) {
    if (element === from || skip?.contains(element) || !reachable(element)) continue
    if (from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING && !from.contains(element)) return element
  }
  return null
}
