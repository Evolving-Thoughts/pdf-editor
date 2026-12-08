import { useCallback, useRef, useState } from 'react'
import { Icon } from './Icon'
import { LockableButton } from './Lockable'
import type { LockReason } from '../core/locks'
import { MenuPopover } from './Menu'
import { useDismiss } from './useDismiss'
import { useHelpWording, useKeysAtHand } from './device'
import { isMoreAction, visibleHint, MORE_ENTRIES, MORE_ITEMS, moreGroups, type MoreActionId, type MoreEntryId, type MoreItemId } from './tools'

/** „Mehr“: every tool beyond the three tasks, each with its single key, in groups with a heading (T26.12); the help last (T26.17). */
export function MoreMenu({ active, lock, singleKeys, onChoose, onAction }: {
  active: MoreItemId | null
  /** Off: the global letter keys are off, so the menu stops advertising them (letters still pick inside the open menu). */
  singleKeys: boolean
  lock: (id: MoreItemId) => LockReason
  onChoose: (id: MoreItemId) => void
  onAction: (id: MoreActionId) => void
}) {
  const [open, setOpen] = useState(false)
  // F1 always works where there are keys; a touch phone has none to name (T27.4).
  const keys = useKeysAtHand(), wording = useHelpWording()
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => setOpen(false), [])
  useDismiss(open, wrapRef, dismiss)
  // One reason for every entry (the foil is lifted, the pages are rebuilt): „Mehr“ itself says it and does not open (T26.13).
  const reasons = MORE_ITEMS.map(item => lock(item.id))
  const menuLock = reasons.every(reason => reason !== null && reason === reasons[0]) ? reasons[0] : null
  const shown = open && !menuLock
  const choose = (id: MoreEntryId) => {
    setOpen(false)
    buttonRef.current?.focus()
    if (isMoreAction(id)) { onAction(id); return }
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
        const item = MORE_ENTRIES.find(entry => entry.key.toLowerCase() === event.key.toLowerCase())
        if (!item) return
        event.preventDefault()
        event.stopPropagation()
        // Through the item itself, so a locked one shows its reason in place.
        const entry = wrapRef.current?.querySelector<HTMLButtonElement>(`[data-item="${item.id}"]`)
        entry?.focus()
        entry?.click()
      }}>
      <LockableButton ref={buttonRef} className="bar-task" aria-haspopup="menu" aria-expanded={shown} reason={menuLock}
        data-tip={singleKeys ? 'Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle und mehr, jedes mit eigener Taste' : 'Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle und mehr'}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => { if (event.key === 'ArrowDown' && !open && !menuLock) { event.preventDefault(); setOpen(true) } }}>
        <Icon name="more" /><span className="bar-label">Mehr</span>
      </LockableButton>
      {shown && (
        <MenuPopover label="Weitere Werkzeuge" className="more-menu-popover" onClose={restore => { setOpen(false); if (restore) buttonRef.current?.focus() }}>
          {moreGroups().map((group, index) => [
            index > 0 && <span key={`${group.id}-separator`} role="separator" className="menu-separator" />,
            <div key={group.id} role="group" aria-labelledby={group.heading ? `more-group-${group.id}` : undefined} aria-label={group.heading ? undefined : group.label} className="menu-group">
              {group.heading && <span id={`more-group-${group.id}`} role="presentation" className="menu-heading">{group.label}</span>}
              {group.entries.map(item => {
                const action = isMoreAction(item.id)
                const keyShown = action ? keys : singleKeys
                return (
                  <LockableButton key={item.id} role="menuitem" data-item={item.id} aria-keyshortcuts={keyShown ? item.key : undefined} data-tip={visibleHint(item, wording)} aria-description={item.place}
                    aria-current={active === item.id ? 'true' : undefined} reason={action ? null : lock(item.id as MoreItemId)}
                    onClick={() => choose(item.id)}>
                    <Icon name={item.icon} />
                    <span className="menu-label">{item.label}</span>
                    {keyShown && <kbd aria-hidden="true">{item.key}</kbd>}
                  </LockableButton>
                )
              })}
            </div>,
          ])}
        </MenuPopover>
      )}
    </div>
  )
}
