import { useEffect, useRef, type ReactNode } from 'react'
import { MENU_ITEM, menuKeys } from './menuKeys'

/** Menu pattern: focus moves in with the first item, then `menuKeys`. */
export function MenuPopover({ label, className, onClose, children }: {
  label: string
  className?: string
  onClose: (restoreFocus: boolean) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>(MENU_ITEM)?.focus() }, [])
  return <div ref={ref} role="menu" aria-label={label} className={`menu-popover${className ? ` ${className}` : ''}`}
    onKeyDown={event => menuKeys(ref.current, onClose)(event)}>{children}</div>
}
