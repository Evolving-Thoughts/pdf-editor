import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'

const ITEM = '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'

/** Menu pattern: focus moves in with the first item, arrows/Home/End walk, Esc closes back to the trigger, Tab leaves. */
export function MenuPopover({ label, className, onClose, children }: {
  label: string
  className?: string
  onClose: (restoreFocus: boolean) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>(ITEM)?.focus() }, [])
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])
    const index = items.indexOf(document.activeElement as HTMLElement)
    const move = (next: number) => { event.preventDefault(); items[(next + items.length) % items.length]?.focus() }
    if (event.key === 'ArrowDown') move(index + 1)
    else if (event.key === 'ArrowUp') move(index < 0 ? -1 : index - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(-1)
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(true) }
    else if (event.key === 'Tab') onClose(false)
  }
  return <div ref={ref} role="menu" aria-label={label} className={`menu-popover${className ? ` ${className}` : ''}`} onKeyDown={onKeyDown}>{children}</div>
}
