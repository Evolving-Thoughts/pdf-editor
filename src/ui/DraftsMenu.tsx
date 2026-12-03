import { useCallback, useEffect, useRef, useState } from 'react'
import type { DraftSummary } from '../core/persistence/drafts'
import { Icon } from './Icon'
import { useDismiss } from './useDismiss'

interface DraftsMenuProps {
  drafts: DraftSummary[]
  activeDraftId: string | null
  loadingDraftId: string | null
  error: string | null
  onMenuOpen: () => void
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => void
  onNewPdf: () => void
}

const dateFormatter = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatDraftMeta(draft: DraftSummary): string {
  const changes = draft.overlayCount === 1 ? '1 Änderung' : `${draft.overlayCount} Änderungen`
  return `${dateFormatter.format(new Date(draft.updatedAt))} · ${formatSize(draft.sizeBytes)} · ${changes}`
}

interface DraftsPopoverProps {
  drafts: DraftSummary[]
  activeDraftId: string | null
  loadingDraftId: string | null
  error: string | null
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => void
  onNewPdf: () => void
  /** restoreFocus: Escape returns to whatever opened the list. */
  onClose: (restoreFocus: boolean) => void
}

/** The list of locally stored drafts; opened from the start bar or the file menu. */
export function DraftsPopover({ drafts, activeDraftId, loadingDraftId, error, onOpenDraft, onDeleteDraft, onNewPdf, onClose }: DraftsPopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('button')?.focus() }, [])
  return (
    <div ref={ref} className="drafts-menu" role="group" aria-label="Gespeicherte Entwürfe"
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(true) } }}>
      {error && (
        <p className="draft-menu-message" role="status">
          {error}
        </p>
      )}
      {!error && drafts.length === 0 && <p className="draft-menu-message">Keine Entwürfe vorhanden.</p>}
      {!error &&
        drafts.map((draft) => {
          const active = draft.id === activeDraftId
          const loading = draft.id === loadingDraftId
          return (
            <div key={draft.id} className={`draft-row${active ? ' active' : ''}`}>
              <button
                type="button"
                className="draft-open"
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  onClose(false)
                  if (!active) onOpenDraft(draft.id)
                }}
              >
                <span className="draft-name">
                  {draft.name}
                  {active && <span className="draft-badge">Aktiv</span>}
                  {loading && <span className="draft-badge">Öffnet…</span>}
                </span>
                <span className="draft-meta">{formatDraftMeta(draft)}</span>
              </button>
              <button
                type="button"
                className="draft-delete"
                title="Entwurf löschen"
                aria-label={`Entwurf „${draft.name}“ löschen`}
                onClick={(event) => {
                  event.stopPropagation()
                  onDeleteDraft(draft.id)
                }}
              ><Icon name="trash" size={18} /></button>
            </div>
          )
        })}
      <button
        type="button"
        className="draft-menu-footer"
        onClick={() => {
          onClose(false)
          onNewPdf()
        }}
      >
        <Icon name="plus" size={18} className="tool-icon" />Neue PDF öffnen…
      </button>
    </div>
  )
}

/** Start-bar button for reopening and deleting locally stored drafts. */
export function DraftsMenu({ onMenuOpen, ...popover }: DraftsMenuProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, wrapRef, close)

  const toggle = () => {
    const nextOpen = !open
    setOpen(nextOpen)
    if (nextOpen) onMenuOpen()
  }

  return (
    <div className="drafts-menu-wrap" ref={wrapRef}>
      <button ref={buttonRef} type="button" className="bar-btn" aria-expanded={open} onClick={toggle}>
        Entwürfe<Icon name="chevron-down" size={16} className="bar-chevron" />
      </button>
      {open && <DraftsPopover {...popover} onClose={restore => { setOpen(false); if (restore) buttonRef.current?.focus() }} />}
    </div>
  )
}
