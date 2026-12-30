import { useEffect, useRef, useState } from 'react'
import { OfflineStatus } from './OfflineStatus'
import type { DraftSummary } from '../core/persistence/drafts'
import type { Leftovers } from '../core/vault/leftovers'
import type { Vault } from '../core/vault/vault'
import { focusAfterRemoval } from './draftFocus'
import { draftDetails, draftNames } from './draftLabels'
import { HelpLink } from './HelpLink'
import { Icon } from './Icon'
import { OpeningStatus } from './OpeningStatus'
import { t } from '../i18n'

interface StartPageProps {
  drafts: DraftSummary[]
  /** Stored entries that do not open and are missing in the list. */
  draftsUnreadable: number
  /** The stored drafts have been read once; before that an empty list says nothing. */
  draftsLoaded: boolean
  draftsError: string | null
  loadingDraftId: string | null
  openingFile: boolean
  /** The editor behind the page is still loading and something of it was asked for (Start.tsx). */
  loading?: boolean
  problem: string | null
  notice: string | null
  /** Rises when focus should land on „Zuletzt bearbeitet“, e.g. after the open draft was deleted. */
  focusRecent: number
  onOpenPdf: () => void
  /** Ends the opening under way; focus goes back to „PDF öffnen“. */
  onCancelOpening: () => void
  /** „Mit der Kamera scannen“ (T39.10). */
  onScan: () => void
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => Promise<boolean>
  /** The vault (T39.1): the list shows only while it is open. */
  vault: Vault
  /** Unlocks. */
  onVault: () => void
  onLockVault: () => void
  /** „Eigene Angaben …“ (T39.3). */
  onDetails: () => void
  onResetVault: () => void
  /** Unencrypted data from an earlier version, said with what it is. */
  leftovers: Leftovers
  leftoverWords: string | null
  onEncryptLeftovers: () => void
  onDeleteLeftovers: () => void
}

/** Without a document: what the editor promises, a place to drop a PDF, and the drafts on this device. */
export function StartPage({
  drafts, draftsUnreadable, draftsLoaded, draftsError, loadingDraftId, openingFile, loading, problem, notice, focusRecent, onOpenPdf, onCancelOpening, onScan, onOpenDraft, onDeleteDraft,
  vault, onVault, onLockVault, onDetails, onResetVault, leftovers, leftoverWords, onEncryptLeftovers, onDeleteLeftovers,
}: StartPageProps) {
  const open = vault.kind === 'open'
  const noVault = vault.kind === 'none' || (vault.kind === 'failed' && vault.method === null) || (vault.kind === 'unlocking' && vault.setup)
  // Nothing of the vault before it is needed: without one there is no list, and the page does not speak of either.
  const showRecent = open || (!noVault && vault.kind !== 'checking') || !!notice || !!leftoverWords
  const kept = !noVault && vault.kind !== 'checking'
  const recentTitle = useRef<HTMLHeadingElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const dragging = useFileDrag()
  const names = draftNames(drafts)
  const noDrafts = open && draftsLoaded && !draftsError && drafts.length === 0 && !draftsUnreadable
  useEffect(() => { if (focusRecent) recentTitle.current?.focus() }, [focusRecent])

  return (
    <main className="start" aria-labelledby="start-title" data-vault={noVault ? 'none' : vault.kind}>
      <h1 id="start-title" className="start-title">{t.start.title}</h1>

      <section className="start-open" aria-label={t.start.openRegion} data-empty={noDrafts || !showRecent || undefined}>
        {/* Dropping works anywhere in the app; this area says so and opens the file picker. */}
        <div className="drop" data-dragging={dragging || undefined} onClick={event => { if (event.target === event.currentTarget) onOpenPdf() }}>
          <span className="drop-icon" aria-hidden="true"><Icon name="upload" size={24} /></span>
          <p className="drop-big">{dragging ? t.start.dropRelease : t.start.dropHere}</p>
          <p className="drop-or">{t.start.or}</p>
          <button ref={openButton} type="button" className="drop-button" onClick={onOpenPdf}><Icon name="file" />{t.start.open}</button>
          <button type="button" className="drop-button drop-scan" onClick={onScan}><Icon name="camera" />{t.start.scan}</button>
        </div>
        {openingFile && <OpeningStatus className="start-status" onCancel={() => { openButton.current?.focus(); onCancelOpening() }} />}
        {loading && <p role="status" className="start-status">{t.start.loading}</p>}
        {problem && <p role="alert" className="error start-error">{problem}</p>}

        {showRecent && <h2 id="recent-title" ref={recentTitle} tabIndex={-1} className="recent-title">{t.start.recent}</h2>}
        {notice && <p className="recent-notice"><Icon name="check" size={16} />{notice}</p>}
        {leftoverWords && <div className="vault-leftovers" role="group" aria-label={t.vault.name}>
          <p><Icon name="warning" size={16} />{t.vault.leftovers(leftoverWords)}</p>
          {leftovers.kind === 'present' && leftovers.failed.length > 0 &&
            <p>{t.vault.leftoverFailed(leftovers.failed.map(name => name === 'signature' ? t.vault.leftoverSignatureName : name === 'stamps' ? t.vault.leftoverStampsName : name).join(', '))}</p>}
          {leftovers.kind === 'moving' ? <p role="status">{t.vault.moving}</p> : <div className="vault-actions">
            <button type="button" className="vault-go" disabled={leftovers.kind !== 'present'} onClick={onEncryptLeftovers}><Icon name="lock" size={16} />{t.vault.encryptLeftovers}</button>
            <button type="button" disabled={leftovers.kind !== 'present'} onClick={onDeleteLeftovers}>{t.vault.deleteLeftovers}</button>
          </div>}
        </div>}
        {!open && !noVault && vault.kind !== 'checking' && <div className="vault-state" aria-busy={vault.kind === 'unlocking'}>
          <p className="recent-empty"><Icon name="lock" size={16} />{vault.kind === 'unlocking' ? t.vault.unlocking : t.vault.lockedNote}</p>
          <div className="vault-actions">
            <button type="button" className="vault-go vault-quiet" disabled={vault.kind === 'unlocking'} onClick={onVault}>{t.vault.unlock}</button>
            <button type="button" className="vault-reset" onClick={onResetVault}>{t.vault.reset}</button>
          </div>
        </div>}
        {open && <div className="recent" aria-busy={!draftsLoaded}>
          {draftsError && <p className="recent-empty" role="status">{draftsError}</p>}
          {noDrafts && (
            <p className="recent-empty">{t.start.noDrafts}</p>
          )}
          {/* A problem stands above the list, which stays: deleting older entries is how a full storage is freed (Gemini 5). */}
          {drafts.length > 0 && (
            <ul ref={list} className="recent-list" aria-labelledby="recent-title">
              {drafts.map((draft, index) => {
                const name = names.get(draft.id) ?? draft.name
                return (
                  <li key={draft.id} className="recent-row">
                    <button type="button" className="draft-open recent-open" onClick={() => onOpenDraft(draft.id)}>
                      <span className="recent-sheet" aria-hidden="true">
                        {draft.preview ? <img className="recent-preview" src={draft.preview} alt="" decoding="async" /> : <Icon name="file" />}
                      </span>
                      <span className="recent-text">
                        <span className="recent-name">{name}</span>
                        <span className="recent-meta">{draftDetails(draft)}{draft.id === loadingDraftId && t.start.draftOpening}</span>
                      </span>
                      <span className="recent-go" aria-hidden="true">{t.start.draftGo}</span>
                    </button>
                    <button type="button" className="draft-delete recent-delete" data-tip={t.start.deleteDraft} aria-label={t.start.deleteDraftNamed(name)}
                      onClick={event => {
                        const row = event.currentTarget.closest('li')
                        void onDeleteDraft(draft.id).then(deleted => { if (deleted) focusAfterRemoval(list.current, row, index, () => recentTitle.current) })
                      }}>
                      <Icon name="trash" size={18} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {draftsUnreadable > 0 && <p className="recent-empty">{t.drafts.unreadable(draftsUnreadable)}</p>}
        </div>}
        <div className="start-note">
          {kept && <Icon name="lock" size={18} />}
          <div>
            {kept && t.start.draftsHere}
            {open && <button type="button" className="vault-lock" onClick={onDetails}>{t.details.open}</button>}
            {open && <button type="button" className="vault-lock" onClick={onLockVault}>{t.vault.lock}</button>}
            <details>
              <summary>{t.common.moreAbout}<Icon name="chevron-down" size={16} /></summary>
              <p>{kept ? t.start.draftsMore : t.vault.nothingKept}</p>
              <HelpLink topic="datenschutz" />
            </details>
          </div>
        </div>
      </section>

      <div className="start-explain">
        <p className="start-lede">{t.start.lede}</p>
        <figure className="steps">
          <StepsDrawing />
          <ol className="steps-caps">
            <li><b>{t.start.stepOriginal}</b>{t.start.stepOriginalNote}</li>
            <li><b>{t.start.stepFoil}</b>{t.start.stepFoilNote}</li>
            <li><b>{t.start.stepFinal}</b>{t.start.stepFinalNote}</li>
          </ol>
        </figure>
        <section className="usp" aria-labelledby="usp-title">
          <div>
            <h2 id="usp-title">{t.start.uspTitle}</h2>
            <p>{t.start.uspNote}</p>
          </div>
          <p className="demo" role="img" aria-label={t.start.demoLabel}>
            {t.start.demoBefore}<del>{t.start.demoOld}</del> <ins>{t.start.demoNew}</ins>{t.start.demoAfter}
          </p>
        </section>
      </div>
      <OfflineStatus />
    </main>
  )
}

/** Whether files are being dragged over the window. Counted on the window, because the app's drop handler stops the event. */
function useFileDrag() {
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    let depth = 0
    const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
    const enter = (event: DragEvent) => { if (hasFiles(event)) { depth += 1; setDragging(true) } }
    const leave = (event: DragEvent) => { if (hasFiles(event)) { depth = Math.max(0, depth - 1); if (!depth) setDragging(false) } }
    const done = () => { depth = 0; setDragging(false) }
    window.addEventListener('dragenter', enter, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('drop', done, true)
    window.addEventListener('dragend', done, true)
    return () => {
      window.removeEventListener('dragenter', enter, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('drop', done, true)
      window.removeEventListener('dragend', done, true)
    }
  }, [])
  return dragging
}

/** Original → foil with the edits → finished PDF. The sheets are paper and stay white in the dark scheme. */
function StepsDrawing() {
  const lines = (x: number, skip?: number) =>
    [[40, 60], [60, 92], [72, 84], [84, 74], [104, 92], [116, 60], [158, 56]]
      .filter(([y]) => y !== skip)
      .map(([y, w]) => `M${x} ${y}h${w}`).join('')
  const signature = (x: number) => `M${x} 152c4-8 6-14 9-14s-2 14 2 14 5-9 8-9 1 7 4 7 4-4 7-4`
  return (
    <svg className="steps-drawing" viewBox="0 0 640 190" aria-hidden="true" focusable="false">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect className="sheet" x="40" y="20" width="120" height="160" rx="2" />
        <path className="sheet-text" d={lines(54)} />
        <path className="step-arrow" d="M186 100h44M222 92l8 8-8 8" />
        <rect className="sheet" x="260" y="20" width="120" height="160" rx="2" />
        <path className="sheet-text" d={lines(274)} />
        <g className="foil">
          <rect className="foil-sheet" x="250" y="8" width="140" height="176" rx="4" />
          <rect className="foil-field" x="270" y="78" width="80" height="12" rx="2" />
          <path className="sheet-signature" d={signature(278)} />
          <rect className="foil-check" x="356" y="100" width="14" height="14" rx="3" />
        </g>
        <path className="step-arrow" d="M406 100h44M442 92l8 8-8 8" />
        <rect className="sheet sheet-final" x="480" y="20" width="120" height="160" rx="2" />
        <path className="sheet-text" d={lines(494, 84)} />
        <path className="sheet-written" d="M494 84h74" />
        <path className="sheet-signature" d={signature(498)} />
        <rect className="sheet-box" x="576" y="100" width="14" height="14" rx="3" />
      </g>
    </svg>
  )
}
