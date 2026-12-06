import type { KeyboardEvent } from 'react'

export const MENU_ITEM = '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled), [role="menuitemradio"]:not(:disabled)'

/** Keys of the menu pattern: arrows/Home/End walk the items, Esc closes back to the trigger, Tab leaves. */
export function menuKeys(menu: HTMLElement | null, onClose: (restoreFocus: boolean) => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    const items = Array.from(menu?.querySelectorAll<HTMLElement>(MENU_ITEM) ?? [])
    const index = items.indexOf(document.activeElement as HTMLElement)
    const move = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length]?.focus() }
    if (event.key === 'ArrowDown') move(index + 1)
    else if (event.key === 'ArrowUp') move(index < 0 ? -1 : index - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(-1)
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(true) }
    else if (event.key === 'Tab') onClose(false)
  }
}
