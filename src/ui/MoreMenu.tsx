import { useCallback, useRef, useState } from 'react'
import { Icon } from './Icon'
import { MenuPopover } from './Menu'
import { useDismiss } from './useDismiss'
import { MORE_ITEMS, type MoreItemId } from './tools'

const GROUP_STARTS = new Set<MoreItemId>(['image', 'marker', 'redact', 'table'])

/** „Mehr“: every tool beyond the three tasks, each with its single key. */
export function MoreMenu({ active, disabled, onChoose }: {
  active: MoreItemId | null
  disabled: (id: MoreItemId) => boolean
  onChoose: (id: MoreItemId) => void
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => setOpen(false), [])
  useDismiss(open, wrapRef, dismiss)
  const choose = (id: MoreItemId) => {
    if (disabled(id)) return
    setOpen(false)
    buttonRef.current?.focus()
    onChoose(id)
  }

  return (
    <div className="more-menu" ref={wrapRef}
      onKeyDown={event => {
        if (!open || event.ctrlKey || event.metaKey || event.altKey) return
        const item = MORE_ITEMS.find(entry => entry.key.toLowerCase() === event.key.toLowerCase())
        if (!item) return
        event.preventDefault()
        event.stopPropagation()
        choose(item.id)
      }}>
      <button ref={buttonRef} type="button" className="bar-task" aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true) } }}>
        <Icon name="more" /><span className="bar-label">Mehr</span>
      </button>
      {open && (
        <MenuPopover label="Weitere Werkzeuge" className="more-menu-popover" onClose={restore => { setOpen(false); if (restore) buttonRef.current?.focus() }}>
          {MORE_ITEMS.map(item => [
            GROUP_STARTS.has(item.id) && <span key={`${item.id}-separator`} role="separator" className="menu-separator" />,
            <button key={item.id} type="button" role="menuitem" aria-keyshortcuts={item.key} title={item.hint}
              aria-current={active === item.id ? 'true' : undefined} disabled={disabled(item.id)}
              onClick={() => choose(item.id)}>
              <Icon name={item.icon} />
              <span className="menu-label">{item.label}</span>
              <kbd aria-hidden="true">{item.key}</kbd>
            </button>,
          ])}
        </MenuPopover>
      )}
    </div>
  )
}
