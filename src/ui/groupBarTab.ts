/** What Tab reaches in the group bar and around it. */
export const TABBABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Tab (not Shift+Tab) from a group's frame, or from a drawing's own focus (PageView), goes to the first control of the group bar. */
export function tabIntoGroupBar(event: { key: string; shiftKey: boolean; preventDefault: () => void }) {
  if (event.key !== 'Tab' || event.shiftKey) return
  const first = document.querySelector('.group-bar')?.querySelector<HTMLElement>(TABBABLE)
  if (!first) return
  event.preventDefault()
  first.focus()
}
