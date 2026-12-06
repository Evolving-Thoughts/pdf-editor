import { useCallback, useRef, useState } from 'react'
import { Icon } from './Icon'
import { LockableButton } from './Lockable'
import type { LockReason } from './locks'
import { MenuPopover } from './Menu'
import { useDismiss } from './useDismiss'
import { MORE_ITEMS, type MoreItemId } from './tools'

const GROUP_STARTS = new Set<MoreItemId>(['image', 'marker', 'redact', 'table'])

/** „Mehr“: every tool beyond the three tasks, each with its single key. */
export function MoreMenu({ active, lock, singleKeys, onChoose }: {
  active: MoreItemId | null
  /** Off: the global letter keys are off, so the menu stops advertising them (letters still pick inside the open menu). */
  singleKeys: boolean
  lock: (id: MoreItemId) => LockReason
  onChoose: (id: MoreItemId) => void
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => setOpen(false), [])
  useDismiss(open, wrapRef, dismiss)
  const choose = (id: MoreItemId) => {
    setOpen(false)
    buttonRef.current?.focus()
    onChoose(id)
    // Once the chosen tool is on in its own place in the bar, focus goes there: Enter then sets its object (T22.1).
    requestAnimationFrame(() => {
      const slot = wrapRef.current?.parentElement?.querySelector<HTMLElement>(`.bar-recent-slot [data-command="${id}"][aria-pressed="true"]`)
      if (slot?.getClientRects().length && document.activeElement === buttonRef.current) slot.focus()
    })
  }

  return (
    <div className="more-menu" ref={wrapRef} data-active={active ? '' : undefined}
      onKeyDown={event => {
        if (!open || event.ctrlKey || event.metaKey || event.altKey) return
        const item = MORE_ITEMS.find(entry => entry.key.toLowerCase() === event.key.toLowerCase())
        if (!item) return
        event.preventDefault()
        event.stopPropagation()
        // Through the item itself, so a locked one shows its reason in place.
        const entry = wrapRef.current?.querySelector<HTMLButtonElement>(`[data-item="${item.id}"]`)
        entry?.focus()
        entry?.click()
      }}>
      <button ref={buttonRef} type="button" className="bar-task" aria-haspopup="menu" aria-expanded={open}
        title={singleKeys ? 'Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle und mehr, jedes mit eigener Taste' : 'Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle und mehr'}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true) } }}>
        <Icon name="more" /><span className="bar-label">Mehr</span>
      </button>
      {open && (
        <MenuPopover label="Weitere Werkzeuge" className="more-menu-popover" onClose={restore => { setOpen(false); if (restore) buttonRef.current?.focus() }}>
          {MORE_ITEMS.map(item => [
            GROUP_STARTS.has(item.id) && <span key={`${item.id}-separator`} role="separator" className="menu-separator" />,
            <LockableButton key={item.id} role="menuitem" data-item={item.id} aria-keyshortcuts={singleKeys ? item.key : undefined} title={item.hint} aria-description={item.place}
              aria-current={active === item.id ? 'true' : undefined} reason={lock(item.id)}
              onClick={() => choose(item.id)}>
              <Icon name={item.icon} />
              <span className="menu-label">{item.label}</span>
              {singleKeys && <kbd aria-hidden="true">{item.key}</kbd>}
            </LockableButton>,
          ])}
        </MenuPopover>
      )}
    </div>
  )
}
