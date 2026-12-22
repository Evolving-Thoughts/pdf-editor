import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { DraftsPopover } from './DraftsMenu'
import { pageCountText } from './draftLabels'
import { fileNameParts, shortenName, type ShownName } from './fileNameParts'
import type { DraftSummary } from '../core/persistence/drafts'
import { Icon } from './Icon'
import { LockableButton } from './Lockable'
import type { LockReason } from '../core/locks'
import { MenuPopover } from './Menu'
import { useDismiss } from './useDismiss'
import { t } from '../i18n'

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
  /** Stored entries that do not open and are missing in the list. */
  unreadable: number
  activeDraftId: string | null
  loadingDraftId: string | null
  error: string | null
  /** Which list the file button shows; held outside, because the save line opens the drafts too. */
  open: 'menu' | 'drafts' | null
  onOpen: (list: 'menu' | 'drafts' | null) => void
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => Promise<boolean>
  onNewPdf: () => void
  /** The vault is not open (T39.1): the list is sealed; the menu says so and offers to set up or unlock. */
  vault?: { note: string; action: string; onAction: () => void }
}

/** File name in the bar; everything about the file as a whole lives behind it. */
export function FileMenu({ fileName, pageCount, items, drafts }: {
  fileName: string
  pageCount: number
  items: FileMenuItem[]
  drafts: DraftsMenuData
}) {
  const { open, onOpen: setOpen, ...draftList } = drafts
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => setOpen(null), [setOpen])
  useDismiss(open !== null, wrapRef, dismiss)
  const close = (restoreFocus: boolean) => {
    setOpen(null)
    if (restoreFocus) buttonRef.current?.focus()
  }
  const { nameRef, probeRef, shown } = useNameFit(fileName)

  return (
    <div className="file-menu" ref={wrapRef}>
      <button ref={buttonRef} type="button" className="bar-file" aria-haspopup="menu" aria-expanded={open !== null}
        data-tip={fileName} onClick={() => setOpen(open ? null : 'menu')}
        onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen('menu') } }}>
        <Icon name="file" className="bar-file-icon" />
        <Icon name="menu" className="bar-menu-icon" />
        <span className="file-info">
          {/* Shortened by measure (T26.11): a readable start and the last word, else the last words; „.pdf“ only where it fits. The full name is the accessible name and the title. */}
          <span ref={nameRef} className="file-name" data-fit={shown.fit} aria-hidden="true">
            <span className="file-name-size">{fileName}</span>
            <span className="file-name-shown">
              <span className="file-name-head">{shown.head}</span>
              {shown.word && <span className="file-name-word">{shown.word}</span>}
              {shown.extension && <span className="file-name-ext">{shown.extension}</span>}
            </span>
            <span ref={probeRef} className="file-name-probe" />
          </span>
          <span className="visually-hidden">{fileName} · {pageCountText(pageCount)}</span>
        </span>
        <Icon name="chevron-down" size={16} className="bar-chevron" />
      </button>
      {open === 'menu' && (
        <MenuPopover label={t.bar.file} className="file-menu-popover" onClose={close}>
          {items.map(item => (
            <LockableButton key={item.label} role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked} disabled={item.disabled} reason={item.lock ?? null}
              aria-description={item.detail} aria-keyshortcuts={item.keys?.aria}
              onClick={() => {
                if (item.drafts) { setOpen('drafts'); return }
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

/** Measures the name against its room (T24.7, T26.11) in the font it is shown in; a canvas may not have the web font yet. */
function useNameFit(fileName: string) {
  const nameRef = useRef<HTMLSpanElement>(null)
  const probeRef = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState<ShownName>(() => {
    const { head, word } = fileNameParts(fileName)
    return { fit: 'start', head: head + word, word: '', extension: '' }
  })
  useLayoutEffect(() => {
    const element = nameRef.current, probe = probeRef.current
    if (!element || !probe) return
    const update = () => {
      const width = (text: string) => { probe.textContent = text; return probe.getBoundingClientRect().width }
      // Half a pixel for rounding. With room to spare the element is exactly as wide as the whole name, so that compares without it.
      const room = element.getBoundingClientRect().width
      setShown(width(fileName) <= room + 0.5 ? shortenName(fileName, Infinity, width) : shortenName(fileName, room - 0.5, width))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    let live = true
    void document.fonts?.ready.then(() => { if (live) update() })
    return () => { live = false; observer.disconnect() }
  }, [fileName])
  return { nameRef, probeRef, shown }
}
