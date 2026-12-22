import { useEffect, useRef } from 'react'
import type { DraftSummary } from '../core/persistence/drafts'
import { Icon } from './Icon'
import { draftDetails, draftNames } from './draftLabels'
import { focusAfterRemoval } from './draftFocus'
import { menuKeys } from './menuKeys'
import { t } from '../i18n'

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatDraftMeta(draft: DraftSummary): string {
  const changes = t.drafts.changes(draft.overlayCount)
  return `${draftDetails(draft)} · ${formatSize(draft.sizeBytes)} · ${changes}`
}

interface DraftsPopoverProps {
  drafts: DraftSummary[]
  unreadable: number
  activeDraftId: string | null
  loadingDraftId: string | null
  error: string | null
  onOpenDraft: (id: string) => void
  /** Resolves true once the draft is gone. */
  onDeleteDraft: (id: string) => Promise<boolean>
  onNewPdf: () => void
  /** The vault is not open (T39.1): instead of the list, what it is and how to open it. */
  vault?: { note: string; action: string; onAction: () => void }
  /** restoreFocus: Escape returns to whatever opened the list. */
  onClose: (restoreFocus: boolean) => void
}

/** The list of locally stored drafts in the file menu; the start page shows the same drafts. */
export function DraftsPopover({ drafts, unreadable, activeDraftId, loadingDraftId, error, onOpenDraft, onDeleteDraft, onNewPdf, vault, onClose }: DraftsPopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLButtonElement>(null)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus() }, [])
  const names = draftNames(drafts)
  return (
    <div ref={ref} className="drafts-menu" role="menu" aria-label={!error && drafts.length === 0 ? t.drafts.menuEmpty : t.drafts.menu}
      onKeyDown={event => menuKeys(ref.current, onClose)(event)}>
      {error && (
        <p className="draft-menu-message" role="status">
          {error}
        </p>
      )}
      {vault && <>
        <p className="draft-menu-message">{vault.note}</p>
        <button type="button" role="menuitem" className="draft-menu-footer" onClick={() => { onClose(false); vault.onAction() }}>
          <Icon name="lock" size={18} className="tool-icon" />{vault.action}
        </button>
      </>}
      {!vault && !error && drafts.length === 0 && !unreadable && <p className="draft-menu-message">{t.drafts.none}</p>}
      {/* The list stays under a problem: deleting older entries frees a full storage (Gemini 5). */}
      {!vault &&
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
                  {active && <span className="draft-badge">{t.drafts.active}</span>}
                  {loading && <span className="draft-badge">{t.drafts.opening}</span>}
                </span>
                <span className="draft-meta">{formatDraftMeta(draft)}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="draft-delete"
                data-tip={t.start.deleteDraft}
                aria-label={t.start.deleteDraftNamed(name)}
                onClick={(event) => {
                  event.stopPropagation()
                  const row = event.currentTarget.parentElement
                  void onDeleteDraft(draft.id).then(deleted => { if (deleted) focusAfterRemoval(ref.current, row, index, () => footer.current) })
                }}
              ><Icon name="trash" size={18} /></button>
            </div>
          )
        })}
      {!vault && unreadable > 0 && <p className="draft-menu-message">{t.drafts.unreadable(unreadable)}</p>}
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
        <Icon name="plus" size={18} className="tool-icon" />{t.drafts.openNew}
      </button>
    </div>
  )
}
