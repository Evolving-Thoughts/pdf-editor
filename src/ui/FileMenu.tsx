import { useCallback, useRef, useState } from 'react'
import { DraftsPopover } from './DraftsMenu'
import { pageCountText } from './draftLabels'
import { fileNameParts } from './fileNameParts'
import type { DraftSummary } from '../core/persistence/drafts'
import { Icon } from './Icon'
import { LockableButton } from './Lockable'
import type { LockReason } from './locks'
import { MenuPopover } from './Menu'
import { useDismiss } from './useDismiss'

export interface FileMenuItem {
  label: string
  onSelect: () => void
  disabled?: boolean
  /** Temporarily unavailable: stays focusable and says why when chosen. */
  lock?: LockReason
  /** Shown as a checked menu item, e.g. while the page view is open. */
  checked?: boolean
  /** Opens the drafts list in place instead of running an action. */
  drafts?: boolean
  /** One sentence under the label that tells this entry apart from its neighbours. */
  detail?: string
  keys?: { shown: string; aria: string }
}

export interface DraftsMenuData {
  drafts: DraftSummary[]
  activeDraftId: string | null
  loadingDraftId: string | null
  error: string | null
  onMenuOpen: () => void
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => Promise<boolean>
  onNewPdf: () => void
}

/** File name in the bar; everything about the file as a whole lives behind it. */
export function FileMenu({ fileName, pageCount, items, drafts }: {
  fileName: string
  pageCount: number
  items: FileMenuItem[]
  drafts: DraftsMenuData
}) {
  const [open, setOpen] = useState<'menu' | 'drafts' | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => setOpen(null), [])
  useDismiss(open !== null, wrapRef, dismiss)
  const close = (restoreFocus: boolean) => {
    setOpen(null)
    if (restoreFocus) buttonRef.current?.focus()
  }
  const { onMenuOpen, ...draftList } = drafts
  const name = fileNameParts(fileName)

  return (
    <div className="file-menu" ref={wrapRef}>
      <button ref={buttonRef} type="button" className="bar-file" aria-haspopup="menu" aria-expanded={open !== null}
        title={fileName} onClick={() => setOpen(open ? null : 'menu')}
        onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen('menu') } }}>
        <Icon name="file" className="bar-file-icon" />
        <Icon name="menu" className="bar-menu-icon" />
        <span className="file-info">
          {/* Shortened in the middle: the end of the name and „.pdf“ stay; the full name is the accessible name and the title. */}
          <span className="file-name" aria-hidden="true"><span className="file-name-head">{name.head}</span><span className="file-name-tail">{name.tail}</span></span>
          <span className="visually-hidden">{fileName} · {pageCountText(pageCount)}</span>
        </span>
        <Icon name="chevron-down" size={16} className="bar-chevron" />
      </button>
      {open === 'menu' && (
        <MenuPopover label="Datei" className="file-menu-popover" onClose={close}>
          {items.map(item => (
            <LockableButton key={item.label} role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked} disabled={item.disabled} reason={item.lock ?? null}
              aria-description={item.detail} aria-keyshortcuts={item.keys?.aria}
              onClick={() => {
                if (item.drafts) { onMenuOpen(); setOpen('drafts'); return }
                close(true)
                item.onSelect()
              }}>
              <span className="file-menu-text">{item.label}{item.detail && <small aria-hidden="true">{item.detail}</small>}</span>
              {item.keys && <kbd aria-hidden="true">{item.keys.shown}</kbd>}
              {item.checked && <Icon name="check" size={16} />}
            </LockableButton>
          ))}
        </MenuPopover>
      )}
      {open === 'drafts' && <DraftsPopover {...draftList} onClose={close} />}
    </div>
  )
}
