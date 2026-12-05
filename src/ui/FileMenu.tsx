import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { DraftsPopover } from './DraftsMenu'
import { pageCountText } from './draftLabels'
import { fileNameParts, nameFit, shortenStart, type NameFit } from './fileNameParts'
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
  const { nameRef, measureRef, shown } = useNameFit(fileName)

  return (
    <div className="file-menu" ref={wrapRef}>
      <button ref={buttonRef} type="button" className="bar-file" aria-haspopup="menu" aria-expanded={open !== null}
        title={fileName} onClick={() => setOpen(open ? null : 'menu')}
        onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen('menu') } }}>
        <Icon name="file" className="bar-file-icon" />
        <Icon name="menu" className="bar-menu-icon" />
        <span className="file-info">
          {/* Shortened in the middle: the start, the last word if there is room for it whole, and „.pdf“; the full name is the accessible name and the title. */}
          <span ref={nameRef} className="file-name" data-fit={shown.fit} aria-hidden="true">
            <span className="file-name-size">{fileName}</span>
            <span className="file-name-shown">
              <span className="file-name-head">{shown.head}</span>
              {shown.fit === 'word' && <span className="file-name-word">{name.word}</span>}
              <span className="file-name-ext">{name.extension}</span>
            </span>
            <span ref={measureRef} className="file-name-measure">
              <span>{name.head + name.word}</span><span>{name.word}</span><span>{name.extension}</span><span className="file-name-min" /><span className="file-name-probe" />
            </span>
          </span>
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

/** Measures the name against its room, so the last word only shows whole and beside a readable start (T24.7), and
 * cuts the start by measure, so „…“ sits right before the next part (T25.6). */
function useNameFit(fileName: string) {
  const nameRef = useRef<HTMLSpanElement>(null)
  const measureRef = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState<{ fit: NameFit; head: string }>(() => {
    const { head, word } = fileNameParts(fileName)
    return { fit: 'start', head: head + word }
  })
  useLayoutEffect(() => {
    const element = nameRef.current, measure = measureRef.current
    if (!element || !measure) return
    const update = () => {
      const { head, word } = fileNameParts(fileName)
      const [stem, wordWidth, extension, minHead] = Array.from(measure.children, child => child.getBoundingClientRect().width)
      const probe = measure.lastElementChild as HTMLElement
      const room = element.getBoundingClientRect().width
      const fit = nameFit(room, { stem, word: wordWidth, extension, minHead })
      const start = fit === 'word' ? head : head + word
      if (fit === 'whole') { setShown({ fit, head: start }); return }
      // Measured in the same font as shown (a canvas may not have the web font yet); half a pixel for rounding.
      const width = (text: string) => { probe.textContent = text; return probe.getBoundingClientRect().width }
      // „Mietvertrag … unterschrieben“: a space the name had before the last word stays after „…“.
      const space = fit === 'word' && /\s$/.test(start) ? ' ' : ''
      const headRoom = room - extension - (fit === 'word' ? wordWidth : 0) - (space ? width(space) : 0) - 0.5
      setShown({ fit, head: shortenStart(start, headRoom, width) + space })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    let live = true
    void document.fonts?.ready.then(() => { if (live) update() })
    return () => { live = false; observer.disconnect() }
  }, [fileName])
  return { nameRef, measureRef, shown }
}
