import { useEffect, useLayoutEffect, useRef } from 'react'
import { isPhoneLayout } from './device'
import { focusWhenShown } from './focusWhenShown'

/** The bar's controls are drawn anew when the layout changes, some in another place (`.tab-dock`, `.view-dock`, the footer's
 *  „Exportieren“): what finds the same control in either layout. */
function counterpart(element: Element | null): string | null {
  // The foil's counter on phones; wider, the closed panel's own button stands for it.
  const foil = '.bar-foil, .foil-panel .foil-expand'
  if (element?.closest(foil)) return foil
  if (!element?.closest('.toolbar, .app-footer')) return null
  const command = element.closest<HTMLElement>('[data-command]')?.dataset.command
  if (command) return `.bar-tasks [data-command="${CSS.escape(command)}"]`
  for (const control of ['.bar-tasks .more-menu > button', '.export-button', '.bar-file'])
    if (element.closest(control)) return control
  // Zoom, history, search: named the same in both layouts.
  const label = element.closest('button[aria-label]')?.getAttribute('aria-label')
  return label ? `:is(.toolbar, .app-footer) button[aria-label="${CSS.escape(label)}"]` : null
}

const shown = (element: HTMLElement) => element.isConnected && element.getClientRects().length > 0 && !element.closest('[inert]')

/**
 * Crossing 640 px draws the tabs, foil, zoom and „Exportieren“ anew, some in another place; the browser drops the focus from
 * the old control (hidden by the media query or taken out), so it would fall to the page body. It goes to the same control in
 * its new place instead. Which control held it is noted as the focus moves, since by the render it is already gone; a press
 * elsewhere or a blur forgets it, and a focus anywhere else at the change is left alone.
 */
export function useFocusAcrossLayouts(phone: boolean) {
  const held = useRef<string | null>(null)
  const layout = useRef(phone)
  useEffect(() => {
    const focused = (event: FocusEvent) => { held.current = counterpart(event.target as Element) }
    const pressed = (event: PointerEvent) => { if (!(event.target instanceof Element && counterpart(event.target))) held.current = null }
    // Left for nothing in the same layout (blur()): not the layout's doing.
    const left = (event: FocusEvent) => { if (!event.relatedTarget && isPhoneLayout() === layout.current) held.current = null }
    window.addEventListener('focusin', focused, true)
    window.addEventListener('focusout', left, true)
    window.addEventListener('pointerdown', pressed, true)
    return () => {
      window.removeEventListener('focusin', focused, true)
      window.removeEventListener('focusout', left, true)
      window.removeEventListener('pointerdown', pressed, true)
    }
  }, [])
  useLayoutEffect(() => {
    if (layout.current === phone) return
    layout.current = phone
    const selector = held.current, now = document.activeElement
    // The browser may not have dropped the focus yet from a control the media query hid: that counts as lost too.
    const lost = !now || now === document.body || (now instanceof HTMLElement && !shown(now))
    if (selector && lost) focusWhenShown(() => [...document.querySelectorAll<HTMLElement>(selector)].find(shown) ?? null, { preventScroll: true })
  }, [phone])
}
