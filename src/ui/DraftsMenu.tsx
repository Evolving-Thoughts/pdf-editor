import { useEffect, useRef } from 'react'
import type { DraftSummary } from '../core/persistence/drafts'
import { Icon } from './Icon'
import { draftDetails, draftNames } from './draftLabels'
import { focusAfterRemoval } from './draftFocus'
import { menuKeys } from './menuKeys'

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatDraftMeta(draft: DraftSummary): string {
  const changes = draft.overlayCount === 1 ? '1 Änderung' : `${draft.overlayCount} Änderungen`
  return `${draftDetails(draft)} · ${formatSize(draft.sizeBytes)} · ${changes}`
}

interface DraftsPopoverProps {
  drafts: DraftSummary[]
  activeDraftId: string | null
  loadingDraftId: string | null
  error: string | null
  onOpenDraft: (id: string) => void
  /** Resolves true once the draft is gone. */
  onDeleteDraft: (id: string) => Promise<boolean>
  onNewPdf: () => void
  /** restoreFocus: Escape returns to whatever opened the list. */
  onClose: (restoreFocus: boolean) => void
}

/** The list of locally stored drafts in the file menu; the start page shows the same drafts. */
export function DraftsPopover({ drafts, activeDraftId, loadingDraftId, error, onOpenDraft, onDeleteDraft, onNewPdf, onClose }: DraftsPopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLButtonElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus() }, [])
  const names = draftNames(drafts)
  return (
    <div ref={ref} className="drafts-menu" role="menu" aria-label={!error && drafts.length === 0 ? 'Gespeicherte Entwürfe · keine vorhanden' : 'Gespeicherte Entwürfe'}
      onKeyDown={event => menuKeys(ref.current, onClose)(event)}>
      {error && (
        <p className="draft-menu-message" role="status">
          {error}
        </p>
      )}
      {!error && drafts.length === 0 && <p className="draft-menu-message">Keine Entwürfe vorhanden.</p>}
      {!error &&
        drafts.map((draft, index) => {
          const name = names.get(draft.id) ?? draft.name
          const active = draft.id === activeDraftId
          const loading = draft.id === loadingDraftId
          return (
            <div key={draft.id} className={`draft-row${active ? ' active' : ''}`} role="none">
              <button
                type="button"
                role="menuitem"
                className="draft-open"
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  onClose(false)
                  if (!active) onOpenDraft(draft.id)
                }}
              >
                <span className="draft-name">
                  {name}
                  {active && <span className="draft-badge">Aktiv</span>}
                  {loading && <span className="draft-badge">Öffnet…</span>}
                </span>
                <span className="draft-meta">{formatDraftMeta(draft)}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="draft-delete"
                data-tip="Entwurf löschen"
                aria-label={`Entwurf „${name}“ löschen`}
                onClick={(event) => {
                  event.stopPropagation()
                  const row = event.currentTarget.parentElement
                  void onDeleteDraft(draft.id).then(deleted => { if (deleted) focusAfterRemoval(ref.current, row, index, () => footer.current) })
                }}
              ><Icon name="trash" size={18} /></button>
            </div>
          )
        })}
      <button
        ref={footer}
        type="button"
        role="menuitem"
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
